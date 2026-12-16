#!/usr/bin/env node
/* So dòng chiến dịch giao diện mới của Desktop (src/shared/campaignRowView.ts) với danh sách chiến dịch Web, bằng chính mã
 * luật của Web (akaAgentWebApp packages/campaign-core/src/runStatusView.ts, CampaignsPage canPause / canResume, ghi chú
 * dưới tên). Anh yêu cầu 16/12/2026: "trình bày thông tin và màu sắc chiến dịch tương tự như phiên bản web".
 *
 *   WEBAPP_REPO=<checkout akaAgentWebApp> node scripts/ui-speed-loop/web-parity.cjs --pool <thư mục data ngoài repo> [--seed 1]
 *
 * Khác biệt có chủ ý (Desktop chi tiết hơn Web, đã có từ phương án tốc độ) được đếm riêng, không tính là lỗi:
 *   - "Bị dừng": tạm dừng do hệ thống (có ghi chú) → đỏ đậm; Web vẫn đỏ nhạt "Tạm dừng".
 *   - "Đang kẹt": chờ / đang chạy mà có lý do khẩn (mất đăng nhập, tài khoản tạm dừng…) → đỏ đậm; Web vẫn theo trạng thái.
 *   - Trạng thái lạ: Web ghi nguyên chữ, Desktop ghi "Không rõ" (cùng màu xám); chiến dịch mang chữ "nháp" xám (Web nét đứt).
 *   - Chữ viết hoa / khoảng trắng / dấu tách rời: Desktop ghi chữ chuẩn ("Tạm dừng"), Web ghi nguyên văn.
 */
const fs = require('node:fs')
const path = require('node:path')
const esbuild = require('esbuild')
const { load, rng, issueBook } = require('./lib.cjs')

const args = Object.fromEntries(process.argv.slice(2).reduce((out, item, index, all) => item.startsWith('--') ? [...out, [item.slice(2), all[index + 1]]] : out, []))
const root = path.resolve(__dirname, '..', '..')
const webRepo = process.env.WEBAPP_REPO || [path.resolve(root, '../../../../akaAgentWebApp'), path.resolve(root, '../akaAgentWebApp')].find(dir => fs.existsSync(dir))
if (!webRepo || !fs.existsSync(path.join(webRepo, 'packages/campaign-core/src/runStatusView.ts'))) { console.error('Đặt WEBAPP_REPO=<checkout akaAgentWebApp>'); process.exit(2) }
if (!args.pool) { console.error('Thiếu --pool <thư mục data>'); process.exit(2) }

const loadAbs = file => {
  const out = esbuild.buildSync({ entryPoints: [file], bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent' })
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
  return mod.exports
}
const web = loadAbs(path.join(webRepo, 'packages/campaign-core/src/runStatusView.ts'))
// Hai hàm này nằm trong CampaignsPage.tsx của Web (không export): đọc nguyên văn để biết Web đổi luật thì bài này báo.
const pageSource = fs.readFileSync(path.join(webRepo, 'apps/web/src/features/CampaignsPage.tsx'), 'utf8')
const WEB_PAUSE = "const canPauseCampaign = (status: string) => status === 'chờ xử lý' || status === 'đang chạy'"
const WEB_RESUME = "const canResumeCampaign = (status: string) => status === 'tạm dừng'"
const book = issueBook()
book.check('web.rules: luật nút dừng / chạy tiếp của Web đã đổi, cập nhật bài này', pageSource.includes(WEB_PAUSE) && pageSource.includes(WEB_RESUME), {})
const webToggle = status => status === 'chờ xử lý' || status === 'đang chạy' ? 'pause' : status === 'tạm dừng' ? 'resume' : 'none'
const { campaignRowView } = load('src/shared/campaignRowView.ts')

const TONE = { run: 'running', wait: 'waiting', paused: 'paused', done: 'done', bad: 'attention', idle: 'neutral' }
const seed = Number(args.seed || 1)
const R = rng(seed * 104729 + 7)
const now = Date.now()
const real = JSON.parse(fs.readFileSync(path.join(args.pool, 'campaigns.json'), 'utf8'))
const variants = []
for (const row of real) {
  variants.push(row)
  if (R.chance(0.15)) variants.push({ ...row, status: R.pick(['', ' tạm dừng ', 'TẠM DỪNG', 'tạm dừng'.normalize('NFD'), 'lỗi', 'nháp', 'đang xử lý', null]), corrupt: 'status' })
  if (R.chance(0.1)) variants.push({ ...row, note: R.pick(['', '​', '   ', 'Dừng sau 4 data lỗi liên tiếp', '⏳ chạy tiếp lúc 09:00 (LIM01)', null]), corrupt: 'note' })
  if (R.chance(0.05)) variants.push({ ...row, acc: R.pick([null, { ...(row.acc || {}), login: R.pick(['chưa đăng nhập', 'checkpoint', '', 'đã đăng nhập']) }]), corrupt: 'account' })
}

const intended = { stopped: 0, stuck: 0, unknownWord: 0 }
let compared = 0
for (const row of variants) {
  const acc = row.acc || null
  const account = acc ? { id: acc.id || 1, name: acc.name || 'TK', flatformType: acc.type, loginStatus: acc.login, status: acc.status || 'chờ xử lý', isActive: acc.active !== false,
    isDelete: false, isZaloShowWeb: !!acc.web, isZaloServer: !!acc.server, mobileDeviceId: acc.type === 'sms' ? 'device-1' : null } : null
  const campaign = { id: 1, name: row.name || '', actionId: row.action, status: row.status, note: row.note, schedule: row.schedule, dailyStopTime: row.dailyStopTime,
    scheduleType: row.scheduleType || 'daily', completedAt: row.completedAt, lastRunAt: row.lastRunAt, accountId: account?.id, extraSettings: {} }
  let view
  try { view = campaignRowView({ campaign, account, note: row.note, nowMs: now }) }
  catch (error) { book.check('row.throw: dòng Desktop ném lỗi', false, { status: row.status, error: String(error) }); continue }
  compared += 1
  const status = typeof row.status === 'string' ? row.status : ''
  const webView = web.runStatusView(status)
  // Ký tự ẩn (U+200B…): Web vẽ một dòng trống, Desktop bỏ; không tính là ghi chú.
  const webNote = typeof row.note === 'string' ? row.note.replace(/[\u200B-\u200D\u2060\uFEFF]/g, '').trim() : ''
  const ex = { status: row.status, note: (row.note || '').slice(0, 80), login: acc?.login, corrupt: row.corrupt || null, desktop: { word: view.statusWord, tone: view.statusTone, toggle: view.toggle, hint: view.hint.slice(0, 80) }, web: { label: webView.label, tone: webView.tone } }
  const desktopTone = TONE[view.statusTone]
  if (desktopTone === webView.tone) {
    // Chữ viết hoa / có khoảng trắng: Web ghi nguyên văn ("TẠM DỪNG"), Desktop ghi chữ chuẩn; so với chữ chuẩn của Web.
    const webClean = web.runStatusView(status.normalize('NFC').trim().toLocaleLowerCase('vi-VN')).label
    if (view.statusWord !== 'Không rõ') book.check('label: cùng màu mà chữ trạng thái khác Web', view.statusWord === webClean || view.statusWord === 'Đang dừng…' || view.statusWord === 'Đang chạy tiếp…', ex)
    else intended.unknownWord += 1
  } else if (view.statusWord === 'Bị dừng' && webView.tone === 'paused') intended.stopped += 1
  else if (view.statusWord === 'Đang kẹt' && (webView.tone === 'waiting' || webView.tone === 'running')) intended.stuck += 1
  // "nháp" không bao giờ là trạng thái của chiến dịch trong DB (bản nháp lưu riêng, Desktop vẽ bằng CampaignDraftListRow có viền
  // nét đứt); dòng chiến dịch mang chữ này thì xám như trạng thái lạ.
  else if (webView.tone === 'draft' && view.statusTone === 'idle') intended.unknownWord += 1
  else book.check('tone: màu trạng thái khác Web mà không phải khác biệt có chủ ý', false, ex)
  // Nút cạnh trạng thái: Desktop dùng trạng thái đã chuẩn hoá (khoảng trắng, chữ hoa, NFD), Web so nguyên chữ.
  const normalized = status.normalize('NFC').trim().toLocaleLowerCase('vi-VN')
  book.check('toggle: nút dừng / chạy tiếp khác Web', view.toggle === webToggle(normalized), ex)
  // Màu đỏ cho tạm dừng (anh chốt 16/12/2026): không bao giờ xám.
  if (normalized === 'tạm dừng') book.check('paused.red: chiến dịch tạm dừng không có màu đỏ', view.statusTone === 'paused' || view.statusTone === 'bad', ex)
  // Ghi chú dưới tên: Web hiện mọi ghi chú có chữ (kể cả chiến dịch đã xong); Desktop hiện ghi chú hoặc lý do ngắn do app dựng.
  if (webNote) book.check('note: Web có ghi chú dưới tên mà Desktop không hiện gì', view.hint.length > 0, ex)
}

const issues = book.list()
console.log(`So với Web, hạt giống ${seed}: ${compared} dòng (${real.length} chiến dịch thật + ca sai lệch), ${book.checks} phép kiểm.`)
console.log(`  Khác có chủ ý: Bị dừng ${intended.stopped}, Đang kẹt ${intended.stuck}, trạng thái lạ ghi "Không rõ" ${intended.unknownWord}`)
for (const issue of issues) {
  console.log(`  ${String(issue.count).padStart(5)}  ${issue.kind}`)
  for (const example of issue.examples.slice(0, 2)) console.log(`         ${JSON.stringify(example).slice(0, 400)}`)
}
console.log(issues.length ? `${issues.length} loại khác Web` : 'Khớp Web (trừ khác biệt có chủ ý)')
if (args.out) fs.writeFileSync(args.out, JSON.stringify({ seed, compared, intended, issues }, null, 2))
process.exitCode = issues.length ? 1 : 0
