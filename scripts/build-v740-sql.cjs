#!/usr/bin/env node
// V740: Đăng tin BĐS, đợt 2 (tự đăng Batdongsan + Nhà Tốt). Phương án: docs/BDS_LISTING_POST_PLAN.md mục 3.10–3.12; form thật của hai trang:
// docs/BDS_LISTING_POST_DOT0.md và docs/BDS_LISTING_POST_DOT2.md. Anh giao làm theo thứ tự đợt 2 → 3 → 4 ngày 08/12/2026.
//
// Một giao dịch (có DDL: CREATE FUNCTION + thay thân claim / hạn mức làm PostgREST nạp lại schema, apply ngoài giờ làm việc):
//   - public.aka_agent_web_post_org_enabled(bigint): tổ chức bật web_post.campaigns (như aka_agent_web_scan_org_enabled của V618).
//   - aka_agent_engine_claim_target_v1: tài khoản Website chạy chiến dịch web_post_* thì cổng theo web_post.campaigns (quét data giữ web_scan).
//   - aka_agent_engine_action_limit: mã web_post_* lấy mặc định / trần theo web_post.campaigns.limits (5 / 20), không theo web_scan (100 / 500).
//   - Mã lỗi WP01–WP10 + chính sách; 6 block "[engine] web_post_<trang>_*"; web_post.campaigns.autoPost = true (Desktop mới thấy thì Lưu tạo
//     chiến dịch chờ chạy thay vì tạm dừng).
// Thân claim / hạn mức lấy từ pg_get_functiondef production đọc 08/12/2026 (scripts/fixtures/listing-post/v740-live-20261208.json), kiểm md5 trước
// / sau. Phải apply sau V738. Câu cho khách của WP01–WP08 là bản nháp, anh duyệt lúc thử thật.
// Chạy: node scripts/build-v740-sql.cjs (ghi migration + bản gỡ). Không sửa tay các file sinh ra.
'use strict'
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const { buildSync } = require('esbuild')

const ROOT = path.resolve(__dirname, '..')
const md5 = text => crypto.createHash('md5').update(text, 'utf8').digest('hex')
const NAME = 'migration_v740_listing_post_runner'
const ROLLBACK = 'rollback_v740_listing_post_runner'
const BLOCK_DIR = path.join(ROOT, 'scripts/listing-post/blocks')
const LIVE = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/listing-post/v740-live-20261208.json'), 'utf8'))
const LIVE_MD5 = { claim: 'df8abcf632bcab8afe71cd0776093c2a', limit: 'dc5f819d9e16e5e63d34e5b26eb10db0' }
for (const key of Object.keys(LIVE_MD5)) {
  if (md5(LIVE[key]) !== LIVE_MD5[key]) throw new Error(`${key}: md5 ${md5(LIVE[key])} khác bản production đã đọc (${LIVE_MD5[key]})`)
}

function loadShared() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'build-v740-'))
  try {
    buildSync({ stdin: { contents: `export * from './src/shared/listingPost'; export * from './src/shared/listingPostRun'; export * from './src/shared/listingPostPrecheck'`, resolveDir: ROOT },
      outfile: path.join(tmp, 'm.cjs'), bundle: true, platform: 'node', logLevel: 'silent' })
    return require(path.join(tmp, 'm.cjs'))
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}
const m = loadShared()
const quote = text => `'${String(text).replace(/'/g, "''")}'`
const dollar = (tag, text) => {
  if (text.includes(`$${tag}$`)) throw new Error(`nội dung chứa $${tag}$`)
  return `$${tag}$${text}$${tag}$`
}
function patch(text, from, to, label) {
  const n = text.split(from).length - 1
  if (n !== 1) throw new Error(`${label}: cần đúng 1 chỗ, thấy ${n}`)
  return text.replace(from, () => to)
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// Thân hàm vá

const CLAIM_FROM = `    IF NOT public.aka_agent_web_scan_org_enabled(coalesce(c.organization_id, a.organization_id)) THEN
      RETURN jsonb_build_object('status', 'not_enabled');
    END IF;`
const CLAIM_TO = `    -- V740: đăng tin BĐS (web_post_*) theo web_post.campaigns; quét data theo web_scan.campaigns.
    -- CASE trong ngoặc: PL/pgSQL cắt điều kiện IF ở chữ THEN đầu tiên ngoài ngoặc.
    IF NOT (CASE WHEN c.action_id LIKE 'web\\_post\\_%'
                 THEN public.aka_agent_web_post_org_enabled(coalesce(c.organization_id, a.organization_id))
                 ELSE public.aka_agent_web_scan_org_enabled(coalesce(c.organization_id, a.organization_id)) END) THEN
      RETURN jsonb_build_object('status', 'not_enabled');
    END IF;`
const LIMIT_FROM = `    SELECT CASE WHEN pg_input_is_valid(s.value, 'jsonb') THEN s.value::jsonb->'limits' END INTO v_web
      FROM public.auto_system_settings s WHERE s.key = 'web_scan.campaigns' AND s.is_active LIMIT 1;
    v_web_default := coalesce(public.aka_agent_engine_positive(v_web->'defaultDaily'), 100);
    v_web_max := coalesce(public.aka_agent_engine_positive(v_web->'maxDaily'), 500);`
const LIMIT_TO = `    -- V740: đăng tin BĐS theo web_post.campaigns.limits (mặc định 5 tin / ngày, trần 20); quét data theo web_scan.campaigns.limits.
    SELECT CASE WHEN pg_input_is_valid(s.value, 'jsonb') THEN s.value::jsonb->'limits' END INTO v_web
      FROM public.auto_system_settings s
     WHERE s.key = CASE WHEN p_action_code LIKE 'web\\_post\\_%' THEN 'web_post.campaigns' ELSE 'web_scan.campaigns' END AND s.is_active LIMIT 1;
    v_web_default := coalesce(public.aka_agent_engine_positive(v_web->'defaultDaily'), CASE WHEN p_action_code LIKE 'web\\_post\\_%' THEN 5 ELSE 100 END);
    v_web_max := coalesce(public.aka_agent_engine_positive(v_web->'maxDaily'), CASE WHEN p_action_code LIKE 'web\\_post\\_%' THEN 20 ELSE 500 END);`
const NEXT = {
  claim: patch(LIVE.claim, CLAIM_FROM, CLAIM_TO, 'claim: cổng tổ chức'),
  limit: patch(LIVE.limit, LIMIT_FROM, LIMIT_TO, 'limit: công tắc web_post')
}
const NEXT_MD5 = { claim: md5(NEXT.claim), limit: md5(NEXT.limit) }

// ---------------------------------------------------------------------------------------------------------------------------------------
// Block

const stripComments = text => text.split('\n').filter(line => !/^\s*\/\//.test(line)).join('\n')
const read = name => stripComments(fs.readFileSync(path.join(BLOCK_DIR, name), 'utf8'))
const COMMON = read('post-common.page.js')
const NHATOT_COMMON = read('nhatot-common.page.js')
const BDS_COMMON = read('bds-common.page.js')
const ALONHADAT_COMMON = read('alonhadat-common.page.js')
const CAFELAND_COMMON = read('cafeland-common.page.js')
const GULAND_COMMON = read('guland-common.page.js')
const MUABAN_COMMON = read('muaban-common.page.js')
const siteCommon = name => name.startsWith('nhatot-') ? NHATOT_COMMON + '\n' : name.startsWith('bds-') ? BDS_COMMON + '\n'
  : name.startsWith('alonhadat-') ? ALONHADAT_COMMON + '\n' : name.startsWith('cafeland-') ? CAFELAND_COMMON + '\n'
  : name.startsWith('guland-') ? GULAND_COMMON + '\n' : name.startsWith('muaban-') ? MUABAN_COMMON + '\n' : ''
const pageScript = name => JSON.stringify(COMMON + '\n' + siteCommon(name) + read(`${name}.page.js`))
const BLOCK_COMMON = read('block-common.js')
const B = m.LISTING_POST_BLOCKS
const P = m.LISTING_PRECHECK_BLOCKS
const BLOCKS = [
  { name: B.batdongsanFill, file: 'bds-fill', icon: 'FileText', pages: { READY: 'bds-ready', FILL: 'bds-fill', FILL_MORE: 'bds-fill-more', NEXT: 'bds-next' },
    description: 'Batdongsan bước 1: mở Tạo tin đăng, điền nhu cầu, địa chỉ, loại BĐS, giá, đặc điểm, tiêu đề, mô tả rồi bấm Tiếp tục (trang tự lưu nháp).' },
  { name: B.batdongsanPhotos, file: 'bds-photos', icon: 'Image', pages: { PHOTOS: 'bds-photos', PHOTOS_WAIT: 'bds-photos-wait', NEXT: 'bds-next' },
    description: 'Batdongsan bước 2: tải ảnh tin lên, chờ trang nhận đủ rồi bấm Tiếp tục.' },
  { name: B.batdongsanConfig, file: 'bds-config', icon: 'Settings', pages: { CONFIG: 'bds-config' },
    description: 'Batdongsan bước 3: chọn gói tin thường và số ngày, đọc tổng tiền trang báo (không bấm thanh toán).' },
  { name: B.batdongsanSubmit, file: 'bds-submit', icon: 'Send', pages: { SUBMIT: 'bds-submit', RESULT: 'bds-result' },
    description: 'Batdongsan: bấm nút gửi tin cuối cùng và đọc trang kết quả (bộ chạy ghi dấu "sắp gửi" trước khi gọi).' },
  { name: B.nhatotFill, file: 'nhatot-fill', icon: 'FileText', pages: { READY: 'nhatot-ready', ADDRESS: 'nhatot-address', STREET: 'nhatot-street',
    ADDRESS_DONE: 'nhatot-address-done', DETAILS: 'nhatot-details', PHOTOS: 'nhatot-photos', PHOTOS_WAIT: 'nhatot-photos-wait', CHECK: 'nhatot-check' },
    description: 'Nhà Tốt: mở trang đăng tin, điền loại BĐS, địa chỉ, đặc điểm, tiêu đề, giá, mô tả, "Bạn là", tải ảnh (không bấm Đăng tin).' },
  { name: B.nhatotSubmit, file: 'nhatot-submit', icon: 'Send', pages: { SUBMIT: 'nhatot-submit', RESULT: 'nhatot-result' },
    description: 'Nhà Tốt: bấm "Đăng tin" và đọc trang kết quả (bộ chạy ghi dấu "sắp gửi" trước khi gọi).' },
  { name: B.alonhadatFill, file: 'alonhadat-fill', icon: 'FileText', pages: { READY: 'alonhadat-ready', DETAILS: 'alonhadat-details',
    ADDRESS: 'alonhadat-address', PHOTOS: 'alonhadat-photos', PHOTOS_WAIT: 'alonhadat-photos-wait', CHECK: 'alonhadat-check', CAPTCHA: 'alonhadat-captcha' },
    description: 'Alonhadat: mở trang đăng tin, kiểm đăng nhập, điền loại tin, địa chỉ, đặc điểm, tiêu đề, nội dung, tải ảnh, lấy ảnh mã an toàn (không bấm Đăng tin).' },
  { name: B.alonhadatCaptcha, file: 'alonhadat-captcha', icon: 'KeyRound', pages: { CHECK_CAPTCHA: 'alonhadat-captcha-check', CAPTCHA: 'alonhadat-captcha' },
    description: 'Alonhadat: ghi mã an toàn khách gõ, hỏi trang mã có đúng không (chưa gửi tin); sai thì lấy ảnh mã mới.' },
  { name: B.alonhadatSubmit, file: 'alonhadat-submit', icon: 'Send', pages: { SUBMIT: 'alonhadat-submit', RESULT: 'alonhadat-result' },
    description: 'Alonhadat: bấm "Đăng tin" và đọc kết quả (bộ chạy ghi dấu "sắp gửi" trước khi gọi).' },
  { name: B.cafelandFill, file: 'cafeland-fill', icon: 'FileText', pages: { READY: 'cafeland-ready', CLASSIFY: 'cafeland-classify', NEXT: 'cafeland-next',
    ADDRESS: 'cafeland-address', DETAILS: 'cafeland-details', CONTENT: 'cafeland-content', PHOTOS: 'cafeland-photos', PHOTOS_WAIT: 'cafeland-photos-wait',
    PACKAGE: 'cafeland-package' },
    description: 'Cafeland: mở trang đăng tin (bán / cho thuê), điền loại, vị trí, thông tin nhà, giá, nội dung, tải ảnh, chọn Tin Thường miễn phí, đọc phí (không bấm "Đồng ý đăng tin").' },
  { name: B.cafelandSubmit, file: 'cafeland-submit', icon: 'Send', pages: { SUBMIT: 'cafeland-submit', RESULT: 'cafeland-result' },
    description: 'Cafeland: bấm "Đồng ý đăng tin" và đọc kết quả (bộ chạy ghi dấu "sắp gửi" trước khi gọi).' },
  { name: B.gulandFill, file: 'guland-fill', icon: 'FileText', pages: { READY: 'guland-ready', BASICS: 'guland-basics', ADDRESS: 'guland-address',
    DETAILS: 'guland-details', FINISH: 'guland-finish', CONTENT: 'guland-content', PHOTOS: 'guland-photos', PHOTOS_WAIT: 'guland-photos-wait', CHECK: 'guland-check' },
    description: 'Guland: mở trang ký gửi, điền nhu cầu, loại, vị trí, ô theo phần, tiêu đề, mô tả, tải ảnh, chạy bước kiểm form của trang (không bấm "Đăng bán ngay").' },
  { name: B.gulandSubmit, file: 'guland-submit', icon: 'Send', pages: { SUBMIT: 'guland-submit', RESULT: 'guland-result' },
    description: 'Guland: bấm "Đăng bán ngay" / "Cho thuê ngay" và đọc câu trả lời của trang (bộ chạy ghi dấu "sắp gửi" trước khi gọi).' },
  { name: B.muabanFill, file: 'muaban-fill', icon: 'FileText', pages: { READY: 'muaban-ready', FREE: 'muaban-free', CATEGORY: 'muaban-category',
    ADDRESS: 'muaban-address', DETAILS: 'muaban-details', CONTENT: 'muaban-content', PHOTOS: 'muaban-photos', PHOTOS_WAIT: 'muaban-photos-wait', CHECK: 'muaban-check' },
    description: 'Muaban: mở trang đăng tin, kiểm đăng nhập, liên hệ và lượt "Tin miễn phí", chọn danh mục, địa điểm, ô theo danh mục, tiêu đề, mô tả, tải ảnh (không bấm "Tiếp tục": bấm là tạo tin).' },
  { name: B.muabanSubmit, file: 'muaban-submit', icon: 'Send', pages: { SUBMIT: 'muaban-submit', CREATED: 'muaban-created', STEP2: 'muaban-step2',
    FINAL: 'muaban-final', RESULT: 'muaban-result' },
    description: 'Muaban: bấm "Tiếp tục" (tạo tin), chọn "Tin miễn phí" 0 đ ở bước chọn dịch vụ rồi bấm "Tiếp tục" (bộ chạy ghi dấu "sắp gửi" trước khi gọi).' },
  // Kiểm trên trang lúc khách soạn tin (form của app, src/shared/listingPostPrecheck.ts): chỉ đọc / chọn, không gửi gì.
  { name: P.batdongsan, file: 'bds-precheck', icon: 'SearchCheck', pages: { READY: 'bds-ready', FILL: 'bds-fill' },
    description: 'Batdongsan, kiểm lúc soạn tin: mở Tạo tin đăng, kiểm đăng nhập, chọn nhu cầu + địa chỉ rồi dừng (không bấm Tiếp tục).' },
  { name: P.nhatot, file: 'nhatot-precheck', icon: 'SearchCheck', pages: { READY: 'nhatot-ready', ADDRESS: 'nhatot-address', STREET: 'nhatot-street' },
    description: 'Nhà Tốt, kiểm lúc soạn tin: mở trang đăng tin, kiểm đăng nhập, chọn loại, nhu cầu, địa chỉ, tên đường rồi dừng.' },
  { name: P.alonhadat, file: 'alonhadat-precheck', icon: 'SearchCheck', pages: { READY: 'alonhadat-ready', ADDRESS: 'alonhadat-address' },
    description: 'Alonhadat, kiểm lúc soạn tin: mở trang đăng tin, kiểm đăng nhập + liên hệ của tài khoản, chọn địa chỉ rồi dừng.' },
  { name: P.cafeland, file: 'cafeland-precheck', icon: 'SearchCheck', pages: { READY: 'cafeland-ready', DUP: 'cafeland-dupcheck' },
    description: 'Cafeland, kiểm lúc soạn tin: mở trang đăng tin, kiểm đăng nhập + liên hệ của tài khoản (không chọn loại tin: trang lưu nháp ngay khi chọn).' },
  { name: P.guland, file: 'guland-precheck', icon: 'SearchCheck', pages: { READY: 'guland-ready', BASICS: 'guland-basics', ADDRESS: 'guland-address' },
    description: 'Guland, kiểm lúc soạn tin: mở trang ký gửi, kiểm đăng nhập + liên hệ, chọn nhu cầu, loại, vị trí, đường rồi dừng.' },
  { name: P.muaban, file: 'muaban-precheck', icon: 'SearchCheck', pages: { READY: 'muaban-ready', CATEGORY: 'muaban-category', ADDRESS: 'muaban-address', FREE: 'muaban-free' },
    description: 'Mua Bán, kiểm lúc soạn tin: mở trang đăng tin, kiểm đăng nhập + liên hệ, chọn danh mục và địa điểm rồi dừng (không bấm Tiếp tục).' }
]
for (const block of BLOCKS) {
  let code = fs.readFileSync(path.join(BLOCK_DIR, `${block.file}.block.js`), 'utf8')
  code = `// Sinh từ scripts/listing-post/blocks/${block.file}.block.js (+ block-common.js, *.page.js), không sửa tay trong DB.\n` + BLOCK_COMMON + '\n' + code
  for (const [key, page] of Object.entries(block.pages)) code = code.split(`__PAGE_${key}__`).join(pageScript(page))
  if (/__PAGE_[A-Z_]+__/.test(code)) throw new Error(`${block.name}: còn chỗ giữ chỗ script trang ${code.match(/__PAGE_[A-Z_]+__/)[0]}`)
  if (code.includes('$wpblock$')) throw new Error(`${block.name}: code chứa thẻ dollar-quote`)
  block.code = code
  block.md5 = md5(code)
}
if (BLOCKS.length !== Object.keys(B).length + Object.keys(P).length) throw new Error('thiếu block')

// ---------------------------------------------------------------------------------------------------------------------------------------
// Mã lỗi + chính sách (câu cho khách: bản nháp)

const E = m.LISTING_POST_ERRORS
const ERRORS = [
  { key: 'loginRequired', name: 'Chưa đăng nhập trang đăng tin', title: 'Chưa đăng nhập trang đăng tin',
    help: 'Mở tab Trình duyệt của tài khoản, đăng nhập trang rồi chờ chiến dịch tự chạy lại',
    desc: 'V740: Trang đăng tin đòi đăng nhập: tin giữ lại, khoá riêng thao tác đăng tin của tài khoản 30 phút rồi thử lại.' },
  { key: 'balance', name: 'Tài khoản trang không đủ số dư', title: 'Tài khoản trên trang không đủ số dư để đăng tin',
    help: 'Nạp tiền trên trang rồi bấm Tiếp tục chiến dịch', desc: 'V740: Trang báo không đủ số dư / đòi nạp tiền: tạm dừng chiến dịch, tin giữ lại.' },
  { key: 'feeOverMax', name: 'Phí đăng tin cao hơn mức tối đa', title: 'Phí đăng tin cao hơn mức tối đa đã đặt',
    help: 'Sửa phí tối đa của chiến dịch rồi bấm Tiếp tục', desc: 'V740: Phí trang báo cao hơn phí tối đa của chiến dịch: tạm dừng chiến dịch trước khi gửi, tin giữ lại.' },
  { key: 'siteRejected', name: 'Trang không nhận tin', title: 'Trang không nhận tin', help: null,
    desc: 'V740: Trang báo ô sai / tin trùng / không có địa chỉ của tin: ghi thất bại kèm câu trang báo, không gửi lại.' },
  { key: 'layoutChanged', name: 'Không điền được form đăng tin', title: 'Không điền được form đăng tin trên trang', help: null,
    desc: 'V740: Không thấy ô / nút của form (thường là trang đổi giao diện): tạm dừng chiến dịch, tin giữ lại.' },
  { key: 'listingInvalid', name: 'Tin không đủ để đăng', title: 'Tin chưa đủ thông tin để đăng lên trang', help: 'Sửa tin rồi bấm Tiếp tục',
    desc: 'V740: Tin gốc không còn / không qua bộ kiểm của trang lúc chạy: tạm dừng chiến dịch, tin giữ lại.' },
  { key: 'payStep', name: 'Trang đòi thanh toán thêm sau khi gửi', title: 'Trang đòi thanh toán sau khi gửi tin',
    help: 'Kiểm tra tin trong trang quản lý tin của trang', desc: 'V740: Sau khi bấm gửi trang còn đòi thanh toán: đóng tin, không gửi lại, tạm dừng chiến dịch để khách kiểm tra.' },
  { key: 'photos', name: 'Không tải được ảnh của tin', title: 'Không tải được ảnh của tin lên trang', help: 'Kiểm tra ảnh của tin rồi bấm Tiếp tục',
    desc: 'V740: Ảnh của tin không có trên máy / kho hoặc trang không nhận ảnh: tạm dừng chiến dịch, tin giữ lại.' },
  { key: 'captcha', name: 'Chưa có mã an toàn để gửi tin', title: 'Chưa có mã an toàn để gửi tin',
    help: 'Khi app hiện ảnh mã an toàn, gõ mã rồi bấm Gửi tin',
    desc: 'V740: Trang đòi mã an toàn (Alonhadat) mà khách không gõ / bấm Để sau / gõ sai 3 lần: tin giữ lại, khoá thao tác đăng tin của tài khoản 30 phút rồi hỏi lại.' },
  { key: 'siteQuota', name: 'Trang chưa cho đăng thêm tin', title: 'Trang chưa cho đăng thêm tin hôm nay', help: null,
    desc: 'V740: Trang báo tài khoản hết số tin được đăng (Alonhadat: tài khoản chưa chứng thực chỉ đăng được 2 tin; Muaban: hết lượt Tin miễn phí): tin giữ lại, khoá thao tác đăng tin của tài khoản tới hết ngày.' }
]
for (const item of ERRORS) item.code = E[item.key].code, item.publicCode = E[item.key].publicCode
if (ERRORS.length !== Object.keys(E).length) throw new Error('thiếu mã lỗi')

const FAILED = `(SELECT id FROM public.auto_status WHERE code = 'campaign_detail_failed' AND component_type = 'campaign_detail' ORDER BY id LIMIT 1)`
const policy = (code, o) => `  (${quote(code)}, ${o.actionCode ? quote(o.actionCode) : 'NULL'}, ${o.write ? FAILED : 'NULL'}, ${quote(o.write ? 'write' : 'suppress')}, ${quote(o.log)}, ${o.note == null ? 'NULL' : quote(o.note)}, 'no_count', ${quote(o.streak || 'ignore')}, ${o.threshold || 'NULL'}, ${quote(o.target)}, 'skip', ${o.lock ? `ARRAY[${quote(o.lock)}]::text[]` : `'{}'::text[]`}, ${quote(o.lockMode || 'fixed_minutes')}, ${o.lock && (o.lockMode || 'fixed_minutes') === 'fixed_minutes' ? (o.lockMinutes || 30) : 'NULL'}, ${quote(o.run)}, 'none', ${quote(o.campaign)}, 'none', 'none', ${quote('[V740] ' + o.desc)}, 'v740')`
const ERR = Object.fromEntries(ERRORS.map(item => [item.key, item]))
const noteOf = (item, extra = '') => `${item.title} (${item.publicCode})${extra}${item.help ? `. ${item.help}` : ''}`
const POLICIES = [
  ...m.LISTING_POST_RUNNABLE_SITES.map(site => policy(ERR.loginRequired.code, { actionCode: m.listingPostActionId(site), lock: m.listingPostActionId(site),
    log: `Chưa đăng nhập ${m.LISTING_SITE_LABELS[site]}`, note: `Chưa đăng nhập ${m.LISTING_SITE_LABELS[site]} (${ERR.loginRequired.publicCode}). ${ERR.loginRequired.help}`,
    target: 'requeue', run: 'end_unit', campaign: 'none', desc: ERR.loginRequired.desc })),
  policy(ERR.balance.code, { log: ERR.balance.title, note: noteOf(ERR.balance), target: 'requeue', run: 'end_unit', campaign: 'pause', desc: ERR.balance.desc }),
  policy(ERR.feeOverMax.code, { log: `${ERR.feeOverMax.title}: {message}`, note: noteOf(ERR.feeOverMax, ': {message}'), target: 'requeue', run: 'end_unit', campaign: 'pause', desc: ERR.feeOverMax.desc }),
  policy(ERR.siteRejected.code, { write: true, log: `${ERR.siteRejected.title}: {message}`, note: noteOf(ERR.siteRejected, ': {message}'), target: 'complete', run: 'continue', campaign: 'none', desc: ERR.siteRejected.desc }),
  policy(ERR.layoutChanged.code, { log: `${ERR.layoutChanged.title} ({message})`, note: noteOf(ERR.layoutChanged), target: 'requeue', run: 'end_unit', campaign: 'pause', desc: ERR.layoutChanged.desc }),
  policy(ERR.listingInvalid.code, { log: `${ERR.listingInvalid.title}: {message}`, note: noteOf(ERR.listingInvalid, ': {message}'), target: 'requeue', run: 'end_unit', campaign: 'pause', desc: ERR.listingInvalid.desc }),
  policy(ERR.payStep.code, { write: true, log: `${ERR.payStep.title}: {message}`, note: noteOf(ERR.payStep, ': {message}'), target: 'complete', run: 'end_unit', campaign: 'pause', desc: ERR.payStep.desc }),
  policy(ERR.photos.code, { log: `${ERR.photos.title}: {message}`, note: noteOf(ERR.photos, ': {message}'), target: 'requeue', run: 'end_unit', campaign: 'pause', desc: ERR.photos.desc }),
  // Mã an toàn: chỉ trang có mã an toàn lúc gửi (Alonhadat).
  ...m.LISTING_POST_CAPTCHA_SITES.map(site => policy(ERR.captcha.code, { actionCode: m.listingPostActionId(site), lock: m.listingPostActionId(site),
    log: `${ERR.captcha.title} lên ${m.LISTING_SITE_LABELS[site]} ({message}), thử lại lúc {until}`, note: noteOf(ERR.captcha, ': {message}'),
    target: 'requeue', run: 'end_unit', campaign: 'none', desc: ERR.captcha.desc })),
  ...m.LISTING_POST_RUNNABLE_SITES.map(site => policy(ERR.siteQuota.code, { actionCode: m.listingPostActionId(site), lock: m.listingPostActionId(site),
    lockMode: 'end_of_day', log: `${m.LISTING_SITE_LABELS[site]} chưa cho đăng thêm tin hôm nay: {message}`,
    note: `${m.LISTING_SITE_LABELS[site]} chưa cho đăng thêm tin hôm nay (${ERR.siteQuota.publicCode}): {message}`,
    target: 'requeue', run: 'end_unit', campaign: 'none', desc: ERR.siteQuota.desc })),
  // Lỗi mạng (NET01) trước khi bấm gửi: như NET01 Zalo (V500) / Facebook (V659): tin về hàng đợi, khoá thao tác đăng tin của trang 5 phút,
  // 4 lần liền thì tạm dừng. Không có dòng này thì dòng chung 100 (chạy lại ngay, không bao giờ dừng) làm lượt mở trang + điền form lặp mỗi
  // vòng quét khi trang sập. Ghi chú dừng lấy từ câu chung của NET01.
  ...m.LISTING_POST_RUNNABLE_SITES.map(site => policy('err_network_offline', { actionCode: m.listingPostActionId(site), lock: m.listingPostActionId(site),
    lockMinutes: 5, streak: 'increment', threshold: 4, log: `Kết nối mạng bị gián đoạn, tạm ngưng đăng tin ${m.LISTING_SITE_LABELS[site]} tới {until}`, note: null,
    target: 'requeue', run: 'end_unit', campaign: 'pause',
    desc: `Lỗi mạng khi mở trang / điền tin ${m.LISTING_SITE_LABELS[site]} (trước khi bấm gửi): tin về hàng đợi, khoá 5 phút, 4 lần liền thì tạm dừng.` }))
]

// ---------------------------------------------------------------------------------------------------------------------------------------
// SQL

const SQL = `-- V740 LISTING POST RUNNER. SINH TỪ scripts/build-v740-sql.cjs, không sửa tay.
-- Đăng tin BĐS đợt 2–3: tự đăng Batdongsan + Nhà Tốt + Alonhadat. Hàm công tắc web_post, vá cổng nhận lượt + hạn mức (md5 trước → sau:
--   claim ${LIVE_MD5.claim} → ${NEXT_MD5.claim}; limit ${LIVE_MD5.limit} → ${NEXT_MD5.limit}),
--   mã lỗi WP01–WP10 + chính sách, 6 block "[engine] web_post_*", web_post.campaigns.autoPost = true.
-- Có DDL: apply ngoài giờ làm việc. Phải apply sau V738. Gỡ: ${ROLLBACK}.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '120s';

DO $pre$
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name = ${quote(NAME)}) THEN
      RAISE EXCEPTION 'V740 đã có trong sổ migration, không chạy lại';
    END IF;
  END IF;
  IF to_regprocedure('public.aka_agent_listing_post_v1(text,jsonb)') IS NULL OR NOT EXISTS (SELECT 1 FROM public.auto_system_settings WHERE key = 'web_post.campaigns') THEN
    RAISE EXCEPTION 'V740: chưa apply V738';
  END IF;
  IF to_regprocedure('public.aka_agent_web_post_org_enabled(bigint)') IS NOT NULL THEN RAISE EXCEPTION 'V740: hàm công tắc đã có'; END IF;
  IF md5(pg_get_functiondef('public.aka_agent_engine_claim_target_v1(jsonb)'::regprocedure)) IS DISTINCT FROM ${quote(LIVE_MD5.claim)} THEN
    RAISE EXCEPTION 'V740: thân claim khác bản đã đọc 08/12/2026, sinh lại từ thân đang chạy';
  END IF;
  IF md5(pg_get_functiondef('public.aka_agent_engine_action_limit(bigint,bigint,text)'::regprocedure)) IS DISTINCT FROM ${quote(LIVE_MD5.limit)} THEN
    RAISE EXCEPTION 'V740: thân hạn mức khác bản đã đọc 08/12/2026, sinh lại từ thân đang chạy';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_blocks WHERE name LIKE '[engine] web\\_post\\_%')
     OR EXISTS (SELECT 1 FROM public.auto_error WHERE error_code LIKE 'err\\_web\\_post\\_%' OR public_code LIKE 'WP%')
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = 'v740') THEN
    RAISE EXCEPTION 'V740: đã có dữ liệu đăng tin (lần chạy trước để lại?)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_web_scan_challenge') THEN RAISE EXCEPTION 'V740: thiếu mã WB01 (V618)'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_network_offline') THEN RAISE EXCEPTION 'V740: thiếu mã NET01'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_status WHERE code = 'campaign_detail_failed' AND component_type = 'campaign_detail') THEN
    RAISE EXCEPTION 'V740: không thấy trạng thái campaign_detail_failed';
  END IF;
END $pre$;

-- 1. Công tắc đăng tin theo tổ chức (web_post.campaigns: {"mode": "all"} hoặc {"organizationIds": [...]}).
CREATE FUNCTION public.aka_agent_web_post_org_enabled(p_organization_id bigint)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_raw text;
  v jsonb;
BEGIN
  IF p_organization_id IS NULL THEN RETURN false; END IF;
  SELECT s.value INTO v_raw FROM public.auto_system_settings s WHERE s.key = 'web_post.campaigns' AND s.is_active LIMIT 1;
  IF v_raw IS NULL OR NOT pg_input_is_valid(v_raw, 'jsonb') THEN RETURN false; END IF;
  v := v_raw::jsonb;
  IF jsonb_typeof(v) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
  IF v->>'mode' = 'all' THEN RETURN true; END IF;
  IF jsonb_typeof(v->'organizationIds') = 'array' THEN
    RETURN EXISTS (SELECT 1 FROM jsonb_array_elements(v->'organizationIds') e
                    WHERE jsonb_typeof(e.value) IN ('number', 'string') AND (e.value #>> '{}') = p_organization_id::text);
  END IF;
  RETURN false;
END $function$;
REVOKE ALL ON FUNCTION public.aka_agent_web_post_org_enabled(bigint) FROM PUBLIC;
DO $grants$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'aka_agent_desktop', 'aka_agent_chat_api'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.aka_agent_web_post_org_enabled(bigint) FROM %I', r);
    END IF;
  END LOOP;
END $grants$;

-- 2. Cổng nhận lượt + hạn mức.
${NEXT.claim};

${NEXT.limit};

-- 3. Block (sửa khi trang đổi giao diện không cần phát hành app).
${BLOCKS.map(block => `INSERT INTO public.auto_blocks (name, description, icon, category, kind, code, config_schema, output_schema, default_config, is_builtin)
VALUES (${quote(block.name)}, ${quote(block.description)}, ${quote(block.icon)}, 'web', 'js', ${dollar('wpblock', block.code)}, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, true);`).join('\n')}

-- 4. Mã lỗi (câu cho khách: bản nháp).
INSERT INTO public.auto_error (error_type, error_name, error_desc, error_code, noti_running_process, noti_campaign, public_code, customer_title, customer_help,
  detail_status, counts_toward_limit, counts_toward_bad_target) VALUES
${ERRORS.map(item => `  ('engine', ${quote(item.name)}, ${quote(item.desc)}, ${quote(item.code)}, ${quote(item.title)}, ${quote(item.title)}, ${quote(item.publicCode)}, ${quote(item.title)}, ${item.help ? quote(item.help) : 'NULL'}, ${['siteRejected', 'payStep'].includes(item.key) ? "'thất bại'" : 'NULL'}, false, false)`).join(',\n')};

-- 5. Chính sách theo mã lỗi (tin gửi được thì theo mặc định của engine: tính một lượt, data hoàn thành, nghỉ đủ trước tin sau).
INSERT INTO public.auto_outcome_policies (error_code, action_code, detail_status_id, detail_mode, log_template, campaign_note_template, quota_effect,
  target_streak_effect, streak_threshold, target_effect, remaining_steps, lock_action_codes, lock_mode, lock_minutes, run_effect, pace_mode,
  campaign_effect, account_effect, login_effect, description, source) VALUES
${POLICIES.join(',\n')};

-- 6. Desktop mới thấy autoPost thì Lưu tạo chiến dịch chờ chạy (không còn tạm dừng chờ bản có tự đăng).
UPDATE public.auto_system_settings SET value = jsonb_set(value::jsonb, '{autoPost}', 'true'::jsonb)::text
 WHERE key = 'web_post.campaigns' AND pg_input_is_valid(value, 'jsonb') AND jsonb_typeof(value::jsonb) = 'object';

DO $post$
BEGIN
  IF md5(pg_get_functiondef('public.aka_agent_engine_claim_target_v1(jsonb)'::regprocedure)) IS DISTINCT FROM ${quote(NEXT_MD5.claim)} THEN RAISE EXCEPTION 'V740 postflight: claim'; END IF;
  IF md5(pg_get_functiondef('public.aka_agent_engine_action_limit(bigint,bigint,text)'::regprocedure)) IS DISTINCT FROM ${quote(NEXT_MD5.limit)} THEN RAISE EXCEPTION 'V740 postflight: hạn mức'; END IF;
  IF (SELECT count(*) FROM public.auto_blocks WHERE name LIKE '[engine] web\\_post\\_%') <> ${BLOCKS.length} THEN RAISE EXCEPTION 'V740 postflight: block'; END IF;
${BLOCKS.map(block => `  IF (SELECT md5(code) FROM public.auto_blocks WHERE name = ${quote(block.name)}) IS DISTINCT FROM ${quote(block.md5)} THEN RAISE EXCEPTION 'V740 postflight: code ${block.name}'; END IF;`).join('\n')}
  IF (SELECT count(*) FROM public.auto_error WHERE error_code LIKE 'err\\_web\\_post\\_%') <> ${ERRORS.length} THEN RAISE EXCEPTION 'V740 postflight: mã lỗi'; END IF;
  IF (SELECT count(*) FROM public.auto_outcome_policies WHERE source = 'v740') <> ${POLICIES.length} THEN RAISE EXCEPTION 'V740 postflight: chính sách'; END IF;
  IF (SELECT value::jsonb->'autoPost' FROM public.auto_system_settings WHERE key = 'web_post.campaigns') IS DISTINCT FROM 'true'::jsonb THEN
    RAISE EXCEPTION 'V740 postflight: autoPost';
  END IF;
END $post$;

COMMIT;
`

const ROLLBACK_SQL = `-- Gỡ V740 (đăng tin BĐS đợt 2). SINH TỪ scripts/build-v740-sql.cjs. Trả thân claim / hạn mức về bản production đọc 08/12/2026 (từ chối khi
-- thân đang chạy không phải bản V740), bỏ autoPost, xoá chính sách / mã lỗi / block / hàm công tắc. Còn kết quả đã ghi mã WP thì không xoá
-- được mã lỗi (khoá ngoại): khi đó chỉ đặt web_post.campaigns.autoPost = false là đủ để Desktop thôi tạo chiến dịch chờ chạy.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $pre$
BEGIN
  IF md5(pg_get_functiondef('public.aka_agent_engine_claim_target_v1(jsonb)'::regprocedure)) IS DISTINCT FROM ${quote(NEXT_MD5.claim)}
     OR md5(pg_get_functiondef('public.aka_agent_engine_action_limit(bigint,bigint,text)'::regprocedure)) IS DISTINCT FROM ${quote(NEXT_MD5.limit)} THEN
    RAISE EXCEPTION 'Gỡ V740: thân claim / hạn mức không phải bản V740 (migration sau đã thay), gỡ migration đó trước';
  END IF;
END $pre$;
${LIVE.claim};

${LIVE.limit};

UPDATE public.auto_system_settings SET value = (value::jsonb - 'autoPost')::text WHERE key = 'web_post.campaigns' AND pg_input_is_valid(value, 'jsonb');
DELETE FROM public.auto_outcome_policies WHERE source = 'v740';
DELETE FROM public.auto_account_action_status WHERE disabled_error_code LIKE 'err\\_web\\_post\\_%'
  OR (action_code LIKE 'web\\_post\\_%' AND disabled_error_code = 'err_network_offline');
DELETE FROM public.auto_error WHERE error_code LIKE 'err\\_web\\_post\\_%';
DELETE FROM public.auto_blocks WHERE name LIKE '[engine] web\\_post\\_%';
DROP FUNCTION public.aka_agent_web_post_org_enabled(bigint);
DO $post$
BEGIN
  IF md5(pg_get_functiondef('public.aka_agent_engine_claim_target_v1(jsonb)'::regprocedure)) IS DISTINCT FROM ${quote(LIVE_MD5.claim)} THEN RAISE EXCEPTION 'Gỡ V740 postflight: claim'; END IF;
  IF md5(pg_get_functiondef('public.aka_agent_engine_action_limit(bigint,bigint,text)'::regprocedure)) IS DISTINCT FROM ${quote(LIVE_MD5.limit)} THEN RAISE EXCEPTION 'Gỡ V740 postflight: hạn mức'; END IF;
END $post$;
COMMIT;
`

module.exports = { NAME, ROLLBACK, SQL, ROLLBACK_SQL, BLOCKS, ERRORS, POLICIES, LIVE, LIVE_MD5, NEXT, NEXT_MD5, pageScript, BLOCK_COMMON }

if (require.main === module) {
  // V740 đã apply 09/12/2026 (sổ = file md5 89d6fbe1…): không ghi đè file; sửa block thì viết bản sửa mới (scripts/listing-post/block-fix-sql.cjs; V742, V743).
  if (process.env.V740_REWRITE !== '1') { console.error('V740 đã apply, không ghi đè migration. Sửa block: viết bản sửa mới bằng scripts/listing-post/block-fix-sql.cjs (như build-v743-sql.cjs)'); process.exit(1) }
  fs.writeFileSync(path.join(ROOT, 'migrations', `${NAME}.sql`), SQL)
  fs.writeFileSync(path.join(ROOT, 'migrations', `${ROLLBACK}.sql`), ROLLBACK_SQL)
  console.log(`${NAME}.sql md5 ${md5(SQL)} (${(SQL.length / 1024).toFixed(1)} KB); claim ${NEXT_MD5.claim}, limit ${NEXT_MD5.limit}`)
  for (const block of BLOCKS) console.log(`  ${block.name}: ${block.md5} (${(block.code.length / 1024).toFixed(1)} KB)`)
}
