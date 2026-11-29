#!/usr/bin/env node
/**
 * Hỏi đáp chiến dịch, phần "khách tự xử lý": `src/shared/aiChatGuide.ts` phải là bản chép nguyên văn của akaAgentWebApp
 * `packages/control-api/src/aiChatGuide.ts` (sửa ở WebApp trước rồi chép lại), và phần Desktop dùng đúng các hàm của nó.
 *
 *   WEBAPP_REPO=<checkout akaAgentWebApp> node scripts/ai-chat/guide_contract_smoke.cjs
 *
 * Không có WEBAPP_REPO thì bỏ bước so md5, vẫn kiểm các hàm bằng TypeScript của repo.
 */
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

const root = path.resolve(__dirname, '../..')
const file = path.join(root, 'src/shared/aiChatGuide.ts')
const source = fs.readFileSync(file, 'utf8')
const md5 = text => crypto.createHash('md5').update(text).digest('hex')
let failed = 0
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`); if (!ok) failed += 1 }

if (process.env.WEBAPP_REPO) {
  const upstream = fs.readFileSync(path.join(process.env.WEBAPP_REPO, 'packages/control-api/src/aiChatGuide.ts'), 'utf8')
  check('bản chép trùng md5 với WebApp', md5(upstream) === md5(source), `${md5(source)} / ${md5(upstream)}`)
} else console.log('SKIP so md5 với WebApp (đặt WEBAPP_REPO để chạy)')

check('không trải Set / Map (tsconfig.web.json không đặt target)', !/\[\s*\.\.\.new (Set|Map)\b/.test(source))
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
const mod = { exports: {} }
new Function('module', 'exports', compiled)(mod, mod.exports)
const guide = mod.exports

const json = {
  ma_nguyen_nhan: 'tai-khoan-ban', tu_chay_lai_luc: '09:45 30/11/2026',
  video: { tieu_de: 'Hủy lời mời kết bạn', url: 'https://www.youtube.com/watch?v=lNGdFebtXTk' },
  dieu_khien: [{ loai: 'tiep_tuc' }, { loai: 'xoa_het' }, { loai: 'them_data' }, { loai: 'gioi_han', gia_tri: { huong: 'giam', nghi_giua_2_lan: 300 } }, { loai: 'nhan_ban' }]
}
check('nhận ra câu trả lời khuôn mới', guide.isAiChatGuideAnswer(json) && !guide.isAiChatGuideAnswer({ tom_tat: 'x', can_chuyen_vien: true }))
check('bỏ điều khiển sai dạng, tối đa 3', guide.aiChatGuideControls(json).map(item => item.loai).join(',') === 'tiep_tuc,them_data,gioi_han')
check('tên nút theo Desktop', guide.aiChatGuideControlLabel('them_data', 'desktop') === 'Thêm data' && guide.aiChatGuideControlLabel('tiep_tuc', 'desktop') === 'Tiếp tục chạy')
check('Desktop sửa được chiến dịch Facebook, không đăng nhập lại cho SMS',
  guide.aiChatGuideControlAvailable('sua_chien_dich', 'desktop', 'facebook') && !guide.aiChatGuideControlAvailable('dang_nhap_lai', 'desktop', 'sms'))
const answered = Date.parse('2026-11-29T03:00:00Z')
check('nút hết hạn sau 2 giờ; "Tiếp tục chạy" chỉ khi còn tạm dừng',
  guide.aiChatGuideControlLive('tiep_tuc', answered, answered + 60000, 'tạm dừng') && !guide.aiChatGuideControlLive('tiep_tuc', answered, answered + 60000, 'chờ xử lý')
  && !guide.aiChatGuideControlLive('gioi_han', answered, answered + guide.AI_CHAT_GUIDE_CONTROL_TTL_MS + 1, 'tạm dừng'))
check('giờ tự chạy lại và video đúng dạng', guide.aiChatGuideResumeAt(json) === '09:45 30/11/2026' && guide.aiChatGuideVideo(json).url === json.video.url
  && guide.aiChatGuideVideo({ video: { tieu_de: 'x', url: 'https://example.com/watch?v=lNGdFebtXTk' } }) === null)

const tab = fs.readFileSync(path.join(root, 'src/renderer/src/components/AiChat/AiChatTab.tsx'), 'utf8')
const panel = fs.readFileSync(path.join(root, 'src/renderer/src/components/CampaignPanels/LogPanel.tsx'), 'utf8')
check('khung hỏi đáp dùng phần khách tự xử lý cho khuôn mới, giữ hai nút đánh giá cho khuôn cũ và câu chỉ thông báo',
  tab.includes('isAiChatGuideAnswer(message.answerJson)') && tab.includes('aiChatGuideNeedsAction(message.answerJson)')
    && tab.includes('{!(guideAnswer && needsAction) && <div className="ai-chat-rating"') && tab.includes('{needsAction && <AiChatGuideSolved'))
check('LogPanel nối điều khiển vào lệnh sẵn có', panel.includes('guide={guideHost}') && panel.includes("dang_nhap_lai: 'login'") && panel.includes("updateCampaign(id, { status })"))

if (failed) { console.error(`\n${failed} bước hỏng`); process.exit(1) }
console.log('\nĐạt')
