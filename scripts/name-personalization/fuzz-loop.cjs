// Kiểm thử lặp biến Tên / Họ / Tên đệm (docs/NAME_PERSONALIZATION_PLAN.md mục 6).
// Chạy: WEBAPP_REPO=<akaAgentWebApp> CHAT_REPO=<akaAgentChatApi> node scripts/name-personalization/fuzz-loop.cjs --seed N
//   [--n 4000]          số tên tạo sinh có đáp án (và số mẫu điền biến)
//   [--real <tệp>]      mẫu tên thật lấy chỉ đọc từ DB, để NGOÀI repo: JSON [[nguồn, tên], ...]
//   [--real-n 3000]     số tên thật lấy ngẫu nhiên mỗi vòng
//   [--dump <tệp>]      ghi chi tiết mọi ca hỏng (tệp ngoài repo, có thể chứa tên thật)
// Mỗi vòng: tên tạo sinh có đáp án + tên thật ngẫu nhiên + dữ liệu sai cố ý; kiểm bất biến, đáp án, bộ đọc độc lập theo luật mục 3.1,
// 5 bản chép (akaAgent shared / engine, WebApp campaign-core, ChatApi runtime-protocol / engine) và các đường điền (SMS, bot, xem trước).
// Mã thoát 1 = có ca hỏng. Không in tên thật ra tệp trong repo.
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const esbuild = require('esbuild')

const ROOT = path.resolve(__dirname, '../..')
const arg = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 ? process.argv[index + 1] : fallback
}
const SEED = Number(arg('seed', '1'))
const N = Number(arg('n', '4000'))
const REAL = arg('real', '')
const REAL_N = Number(arg('real-n', '3000'))
const DUMP = arg('dump', '')
const WEBAPP = process.env.WEBAPP_REPO || ''
const CHAT = process.env.CHAT_REPO || ''

// ---------------------------------------------------------------------------------------------------------------- nạp mã
const load = (file, alias = {}) => {
  const out = esbuild.buildSync({
    entryPoints: [file], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent',
    nodePaths: [path.join(ROOT, 'node_modules')], alias
  })
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
  return mod.exports
}
const copies = []
const addCopy = (label, dir) => {
  const name = load(path.join(dir, 'personName.ts'))
  const tpl = load(path.join(dir, 'campaignContentTemplate.ts'))
  copies.push({ label, dir, name, tpl })
}
addCopy('akaAgent shared', path.join(ROOT, 'src/shared'))
addCopy('akaAgent engine', path.join(ROOT, 'packages/campaign-engine/src/content'))
if (WEBAPP) addCopy('WebApp campaign-core', path.join(WEBAPP, 'packages/campaign-core/src'))
if (CHAT) {
  addCopy('ChatApi runtime-protocol', path.join(CHAT, 'packages/runtime-protocol/src'))
  addCopy('ChatApi engine', path.join(CHAT, 'packages/campaign-engine/src/content'))
}
const main = copies[0]
const syntaxA = load(path.join(ROOT, 'src/shared/contentSyntax.ts'))
const smsA = load(path.join(ROOT, 'src/shared/smsContent.ts'))
const keywordBot = load(path.join(ROOT, 'src/shared/keywordBot.ts'))
const eventBot = load(path.join(ROOT, 'packages/campaign-engine/src/eventBot/index.ts'))
const web = WEBAPP ? {
  syntax: load(path.join(WEBAPP, 'packages/campaign-core/src/contentSyntax.ts')),
  sms: load(path.join(WEBAPP, 'packages/campaign-core/src/smsRecipientContent.ts')),
  preview: load(path.join(WEBAPP, 'packages/campaign-core/src/recipientPreview.ts'))
} : null
const chatbot = CHAT ? load(path.join(CHAT, 'packages/chat-domain/src/chatbotEvent.ts'), {
  '@aka-agent-chat/runtime-protocol': path.join(CHAT, 'packages/runtime-protocol/src/index.ts')
}) : null

// ---------------------------------------------------------------------------------------------------------------- tiện ích
let state = SEED >>> 0 || 1
const rnd = () => { state = (state + 0x6D2B79F5) >>> 0; let t = state; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const pick = list => list[Math.floor(rnd() * list.length)]
const chance = p => rnd() < p
const weighted = entries => { let total = 0; for (const [, w] of entries) total += w; let r = rnd() * total; for (const [v, w] of entries) { r -= w; if (r <= 0) return v } return entries[0][0] }
const stripMarks = text => String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').normalize('NFC')
const fold = text => String(text).normalize('NFC').toLocaleLowerCase('vi-VN')
const partsKey = p => `${fold(p.last)}|${fold(p.middle)}|${fold(p.first)}`
const show = value => JSON.stringify(value)

const results = new Map()
const fail = (check, detail) => {
  const entry = results.get(check) || { fail: 0, pass: 0, examples: [] }
  entry.fail++
  if (entry.examples.length < 400) entry.examples.push(detail)
  results.set(check, entry)
}
const pass = check => { const entry = results.get(check) || { fail: 0, pass: 0, examples: [] }; entry.pass++; results.set(check, entry) }
const expect = (check, ok, detail) => (ok ? pass(check) : fail(check, detail))
const notes = new Map()
const note = (key, amount = 1) => notes.set(key, (notes.get(key) || 0) + amount)

// ---------------------------------------------------------------------------------------------------------------- dữ liệu mẫu
const SURNAME_W = [['Nguyễn', 380], ['Trần', 110], ['Lê', 95], ['Phạm', 70], ['Hoàng', 30], ['Huỳnh', 25], ['Phan', 45], ['Vũ', 22], ['Võ', 18],
  ['Đặng', 20], ['Bùi', 20], ['Đỗ', 14], ['Hồ', 13], ['Ngô', 13], ['Dương', 10], ['Lý', 5], ['Đào', 4], ['Đoàn', 4], ['Trương', 5], ['Đinh', 4],
  ['Lâm', 3], ['Mai', 3], ['Hà', 3], ['Lưu', 2], ['Tạ', 2], ['Tô', 2], ['Cao', 2], ['Lương', 2], ['Trịnh', 3], ['Châu', 1], ['Quách', 1], ['Kiều', 1]]
const STRONG = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Huỳnh', 'Phan', 'Vũ', 'Võ', 'Đặng', 'Bùi', 'Đỗ', 'Ngô', 'Trương', 'Đinh', 'Đoàn', 'Trịnh']
const MIDDLE = ['Văn', 'Thị', 'Đức', 'Minh', 'Quốc', 'Hữu', 'Công', 'Thành', 'Xuân', 'Thanh', 'Ngọc', 'Quang', 'Đình', 'Bá', 'Trung', 'Duy',
  'Mạnh', 'Thu', 'Thùy', 'Kim', 'Bảo', 'Hồng', 'Mỹ', 'Diệu', 'Khánh', 'Hoài', 'Gia', 'Anh', 'Tuấn', 'Việt', 'Hải', 'Phương']
const GIVEN = ['An', 'Bình', 'Cường', 'Dũng', 'Hùng', 'Hải', 'Hưng', 'Huy', 'Khoa', 'Long', 'Minh', 'Nam', 'Phong', 'Phúc', 'Quân', 'Sơn',
  'Tài', 'Thắng', 'Tú', 'Tùng', 'Việt', 'Vinh', 'Đạt', 'Đức', 'Hiếu', 'Kiên', 'Trung', 'Tuấn', 'Thành', 'Lan', 'Hoa', 'Hương', 'Hằng', 'Linh',
  'Ngọc', 'Nhung', 'Thảo', 'Trang', 'Vân', 'Yến', 'Nga', 'Hạnh', 'Loan', 'Thủy', 'Dung', 'Giang', 'Uyên', 'Vy', 'Nhi', 'Quỳnh', 'Trinh',
  'Tâm', 'Huyền', 'Oanh', 'Nguyệt', 'Khuê', 'Quyết', 'Tuyết', 'Nghĩa', 'Phượng', 'Thuận', 'Hoàng', 'Lâm', 'Hà', 'Châu', 'Phương']
const ANH_GIVEN = ['Tuấn Anh', 'Việt Anh', 'Đức Anh', 'Lan Anh', 'Ngọc Anh', 'Quỳnh Anh', 'Vân Anh', 'Phương Anh', 'Kim Anh', 'Tú Anh', 'Minh Anh', 'Hải Anh']
const COMPOUND = ['Tôn Thất', 'Tôn Nữ', 'Âu Dương']
/** Họ hiếm không có trong danh sách: chỉ nhận ra nhờ Văn / Thị đứng sau ("Cầm Thị Huyền Trang"). */
const RARE_SURNAMES = ['Cầm', 'Nhữ', 'Chử', 'Danh', 'Thào', 'Phàn', 'Ngần', 'Tẩn', 'Xa', 'Ôn', 'Dư', 'Trì', 'Liêu', 'Thới', 'Lô', 'Cà', 'Bồn', 'Luân']
const HONORIFIC = ['Ông', 'Bà', 'Cô', 'Chú', 'Bác', 'Mr', 'Ms', 'Mrs', 'Dr', 'Mr.', 'A.', 'C.', 'E.', 'Kh', 'Sếp', 'Thầy', 'Chị', 'Em', 'A', 'C', 'E']
const JOB_PREFIX = ['Bác Sĩ', 'Bác Sỹ', 'BS', 'Bs.', 'Dược Sĩ', 'Luật Sư', 'LS', 'Kts', 'Kỹ Sư', 'Giáo Viên', 'GV', 'Cô Giáo', 'Thầy Giáo', 'Ths', 'TS.', 'PGS']
const JOB_SUFFIX = ['Giáo Viên', 'Luật Sư', 'Kiến Trúc Sư', 'Bác Sĩ', 'Kỹ Sư', 'Y Tá', 'Điều Dưỡng', 'Giảng Viên']
const TAGS = ['HN', 'HCM', 'SG', 'DN', 'Sale', 'Sales', 'VIP', 'Agent', 'CEO', 'Admin']
const NOTES = [' (khách sỉ)', ' [VIP]', ' - Sale BĐS', ' | 0912345678', ' / Quận 7', ' – Hà Nội', ', Hà Nội', '; khách cũ', ', 0912 345 678']
const NUMBERS = [' 0912345678', ' 1990', ' 091.234.5678', ' +84912345678', ' 2']
const EMOJI = ['🌸', '❤\ufe0f', '✅', '☘\ufe0f', '👨\u200d👩\u200d👧', '💪', '⭐', '♥\ufe0f', '🇻🇳', '😄']
const ZW = ['\u200b', '\u200c', '\u200d', '\u2060', '\ufeff', '\u00ad']

/** Tên tạo sinh kèm đáp án. `limit`: ca luật đã ghi là không tách được (không tính hỏng). */
function makeTruthName() {
  const form = weighted([['vn3', 55], ['vn2', 14], ['single', 6], ['west2', 8], ['west3a', 4], ['west3b', 5], ['compound', 3], ['anhAfterVan', 3], ['vn4', 2], ['rareVT', 3], ['placeTail', 3], ['west3c', 3], ['tailDup', 2], ['tailRepeat', 2], ['ede', 2], ['momTail', 2], ['yDot', 2], ['gsmVT', 4], ['gsmGL', 3], ['dupGiven', 3], ['givenFirstVT', 4], ['vuGiven', 2], ['west4VT', 3], ['tailDup3', 3], ['west4cc', 2]])
  const surname = weighted(SURNAME_W)
  const middleOne = () => pick(MIDDLE.filter(m => m !== 'Anh'))
  const given = () => (chance(0.15) ? pick(ANH_GIVEN) : pick(GIVEN))
  const strong = () => pick(STRONG)
  const notStrongGiven = () => pick(GIVEN.filter(g => !STRONG.some(s => stripMarks(s).toLowerCase() === stripMarks(g).toLowerCase())))
  let words; let truth; let limit = ''
  switch (form) {
    case 'vn3': { const m = middleOne(); const g = given(); words = [surname, m, g]; truth = { last: surname, middle: m, first: g }; break }
    case 'vn4': { const m = `${middleOne()} ${middleOne()}`; const g = pick(GIVEN); words = [surname, m, g]; truth = { last: surname, middle: m, first: g }; break }
    case 'vn2': { const g = pick(GIVEN); words = [surname, g]; truth = { last: surname, middle: '', first: g }; break }
    case 'single': { const g = pick(GIVEN); words = [g]; truth = { last: '', middle: '', first: g }; break }
    case 'west2': { const g = notStrongGiven(); const s = strong(); words = [g, s]; truth = { last: s, middle: '', first: g }; break }
    case 'west3a': { const g = notStrongGiven(); const m = pick(['Văn', 'Thị']); const s = strong(); words = [g, m, s]; truth = { last: s, middle: m, first: g }; break }
    case 'west3b': {
      const s = strong()
      if (chance(0.3)) { const g = pick(ANH_GIVEN); words = [g, s]; truth = { last: s, middle: '', first: g } } else {
        const m = pick(MIDDLE.filter(x => !['Văn', 'Thị', 'Anh'].includes(x) && !STRONG.includes(x))); const g = pick(GIVEN.filter(x => x !== 'Anh'))
        words = [m, g, s]; truth = { last: s, middle: m, first: g }
      }
      break
    }
    case 'compound': { const s = pick(COMPOUND); const g = given(); words = chance(0.5) ? [s, middleOne(), g] : [s, g]; truth = { last: s, middle: words.length === 3 ? words[1] : '', first: g }; break }
    case 'rareVT': {
      const r = pick(RARE_SURNAMES.filter(x => !O.surnames.includes(x))); const m = chance(0.4) ? `${pick(['Văn', 'Thị'])} ${middleOne()}` : pick(['Văn', 'Thị'])
      const g = pick(GIVEN.filter(x => !STRONG.includes(x))); words = [r, m, g]; truth = { last: r, middle: m, first: g }; break
    }
    case 'placeTail': {
      // Tên kèm tỉnh / thành phố ở cuối: họ + (tên đệm) + tên + nơi, hoặc tên + nơi (tên không phải họ phổ biến).
      const place = pick(PLACES)
      if (chance(0.3)) { const g = pick(GIVEN.filter(x => !STRONG.includes(x))); words = [g, place]; truth = { last: '', middle: '', first: g } } else {
        const m = chance(0.6) ? middleOne() : ''; const g = given(); words = [surname, m, g, place].filter(Boolean); truth = { last: surname, middle: m, first: g }
      }
      break
    }
    case 'tailDup': {
      // Họ ghi thêm ở cuối: họ + tên đệm + tên + họ không làm tên ("Vũ Việt Cường Ngô").
      const m = middleOne(); const g = pick(GIVEN.filter(x => !STRONG.some(y => stripMarks(y).toLowerCase() === stripMarks(x).toLowerCase()))); const t = pick(['Nguyễn', 'Trần', 'Phạm', 'Bùi', 'Đỗ', 'Ngô'])
      words = [surname, m, g, t]; truth = { last: surname, middle: m, first: g }; break
    }
    case 'west3c': {
      // Thứ tự Tây hai họ: tên + họ + họ ("Loan Nguyễn Trần").
      const g = notStrongGiven(); const s2 = pick(STRONG.filter(x => x !== 'Vũ')); const s = strong(); words = [g, s2, s]; truth = { last: s, middle: s2, first: g }; break
    }
    case 'tailRepeat': {
      // Họ ở đầu ghi lại ở cuối: họ (một chữ) + tên đệm + tên + đúng họ đó ("Phan Văn Thành Phan").
      const s1 = pick(SURNAME_W.map(x => x[0]).filter(x => !x.includes(' ') && !O.weak.includes(x)))
      const m = pick(MIDDLE.filter(x => x !== 'Anh' && !STRONG.some(y => stripMarks(y).toLowerCase() === stripMarks(x).toLowerCase())))
      const g = pick(GIVEN.filter(x => !STRONG.some(y => stripMarks(y).toLowerCase() === stripMarks(x).toLowerCase())))
      words = [s1, m, g, s1]; truth = { last: s1, middle: m, first: g }; break
    }
    case 'ede': {
      // Tên Ê Đê / Gia Rai / K'Ho có tiền tố "H'" / "K'" ("Ksor H' Rut", "Niê H'Hen"): giữ đúng như khách viết.
      const lead = pick(['Ksor', 'Niê', 'Siu', 'Rmah', 'Kpă', 'Nay', 'Rơ Châm', 'Êban']); const p = pick(["H'", "K'"]); const g = pick(['Rut', 'Hen', 'Ya', 'Luyn', 'Thao', 'Duyên', 'Yim', 'Len'])
      const tail = chance(0.5) ? `${p} ${g}` : `${p}${g}`; words = [lead, tail]; truth = { last: '', middle: '', first: `${lead} ${tail}` }; break
    }
    case 'momTail': {
      // Ghi chú "mẹ bé ..." sau tên: họ + (tên đệm) + tên + "Mẹ" + tên bé ("Lê Thắm Mẹ Hương Giang").
      const kid = pick(['Bin', 'Su', 'Bé Na', 'Gia Khang', 'Bảo Anh', 'Tôm', 'Cún', 'Bống'])
      const m = chance(0.6) ? middleOne() : ''; const g = given(); words = [surname, m, g, 'Mẹ', kid].filter(Boolean); truth = { last: surname, middle: m, first: g }
      break
    }
    case 'yDot': {
      // Tên một chữ "Ý" / "Y" có dấu chấm ở cuối ("Nguyễn Như Ý.").
      const m = middleOne(); const g = pick(['Ý', 'Y']); words = [surname, m, `${g}.`]; truth = { last: surname, middle: m, first: g }
      break
    }
    case 'gsmVT': {
      // Tên đứng trước họ, sau họ là Văn / Thị ("Hiền Trần Thị", "Hà Phạm Thị Thanh" = Phạm Thị Thanh Hà).
      const s = strong(); const vt = pick(['Văn', 'Thị']); const four = chance(0.4)
      const g = pick(GIVEN.filter(x => !STRONG.some(y => stripMarks(y).toLowerCase() === stripMarks(x).toLowerCase())
        && !['van', 'thi'].includes(stripMarks(x).toLowerCase()) && (!four || !O.surnames.includes(x) || O.givenLike.includes(x))))
      const m = four ? pick(MIDDLE.filter(x => !['Văn', 'Thị', 'Anh'].includes(x) && stripMarks(x).toLowerCase() !== stripMarks(g).toLowerCase())) : ''
      words = [g, s, vt, m].filter(Boolean); truth = { last: s, middle: [vt, m].filter(Boolean).join(' '), first: g }; break
    }
    case 'givenFirstVT': {
      // Tên hai chữ viết trước họ, cuối là Văn / Thị ("Ngọc Diệp Nguyễn Thị" = Nguyễn Thị Ngọc Diệp, "Vân Anh Đặng Thị").
      const vt = pick(['Văn', 'Thị'])
      if (chance(0.25)) { const a = pick(ANH_GIVEN); words = [...a.split(' '), surname, vt]; truth = { last: surname, middle: vt, first: a } } else {
        const g1 = pick(MIDDLE.filter(x => !['Văn', 'Thị', 'Anh'].includes(x))); const g2 = pick(GIVEN)
        words = [g1, g2, surname, vt]; truth = { last: surname, middle: `${vt} ${g1}`, first: g2 }
      }
      break
    }
    case 'dupGiven': {
      // Tên gọi rồi họ tên đầy đủ, chữ đầu lặp tên ("Minh Trần Đức Minh" = Nguyễn Công Minh).
      const s = strong(); const g = pick(GIVEN.filter(x => !STRONG.some(y => stripMarks(y).toLowerCase() === stripMarks(x).toLowerCase())))
      const m = pick(MIDDLE.filter(x => !STRONG.some(y => stripMarks(y).toLowerCase() === stripMarks(x).toLowerCase())))
      words = [g, s, m, g]; truth = { last: s, middle: m, first: g }; break
    }
    case 'gsmGL': {
      // Họ hiếm hay làm tên đứng trước một họ phổ biến ("Hùng Trần Đức" = Trần Đức Hùng).
      const g = pick(O.givenLike); const s = strong()
      const m = pick(MIDDLE.filter(x => !['Văn', 'Thị'].includes(x) && !STRONG.some(y => stripMarks(y).toLowerCase() === stripMarks(x).toLowerCase())))
      words = [g, s, m]; truth = { last: s, middle: m, first: g }; break
    }
    case 'vuGiven': {
      // Họ + tên đệm + "Vũ" (Vũ cũng là họ phổ biến): thứ tự Việt ("Lý Hoàng Vũ", "Hoàng Văn Vũ").
      const h = pick(['Lý', 'Chu', 'Hồ', 'Tạ', 'Lưu', 'Dương', 'Đào', 'Hoàng', 'Lương', 'Tô', 'Cao', 'Lâm', 'Tống', 'Quách', 'Kiều', 'Mã', 'Lục'].filter(x => O.surnames.includes(x) && !O.givenLike.includes(x)))
      const m = pick(MIDDLE.filter(x => !['Anh', 'Thị'].includes(x) && !STRONG.includes(x)))
      words = [h, m, 'Vũ']; truth = { last: h, middle: m, first: 'Vũ' }; break
    }
    case 'west4VT': {
      // Văn / Thị đứng đầu, họ phổ biến đứng cuối, tên bốn chữ ("Thị Lan Phương Nguyễn" = Nguyễn Thị Lan Phương, "Văn Hữu Tài Trần").
      const vt = pick(['Văn', 'Thị']); const s = pick(STRONG.filter(x => !O.strongGiven.includes(x)))
      const clash = x => STRONG.some(y => stripMarks(y).toLowerCase() === stripMarks(x).toLowerCase()) || ['van', 'thi'].includes(stripMarks(x).toLowerCase())
      if (chance(0.25)) {
        const a = pick(ANH_GIVEN.filter(x => !clash(x.split(' ')[0]))); words = [vt, ...a.split(' '), s]; truth = { last: s, middle: vt, first: a }
      } else {
        const m = pick(MIDDLE.filter(x => x !== 'Anh' && !clash(x))); const g = pick(GIVEN.filter(x => x !== 'Anh' && !clash(x)))
        words = [vt, m, g, s]; truth = { last: s, middle: `${vt} ${m}`, first: g }
      }
      break
    }
    case 'tailDup3': {
      // Họ phổ biến + tên + họ không làm tên ghi thêm ở cuối ("Lê Sang Nguyễn" -> Sang); chữ giữa là Vũ thì Vũ là tên ("Lê Vũ Nguyễn").
      const h = strong(); const t = pick(['Nguyễn', 'Trần', 'Phạm', 'Bùi', 'Đỗ', 'Ngô'])
      const g = chance(0.1) ? 'Vũ' : pick(GIVEN.filter(x => !STRONG.some(y => stripMarks(y).toLowerCase() === stripMarks(x).toLowerCase()) && !['van', 'thi'].includes(stripMarks(x).toLowerCase())))
      words = [h, g, t]; truth = { last: h, middle: '', first: g }; break
    }
    case 'west4cc': {
      // Tên hai chữ rồi hai họ, họ cuối không làm tên ("Kim Loan Võ Nguyễn" -> Loan, tên đệm Võ Kim; "Phương Anh Đặng Đỗ" -> Phương Anh).
      const clash = x => STRONG.some(y => stripMarks(y).toLowerCase() === stripMarks(x).toLowerCase()) || ['van', 'thi'].includes(stripMarks(x).toLowerCase())
      const a = chance(0.4) ? pick(ANH_GIVEN.filter(x => !clash(x.split(' ')[0]))).split(' ') : [pick(MIDDLE.filter(x => x !== 'Anh' && !clash(x))), pick(GIVEN.filter(x => !clash(x)))]
      const s2 = pick(STRONG.filter(x => !O.strongGiven.includes(x))); const t = pick(['Nguyễn', 'Trần', 'Phạm', 'Bùi', 'Đỗ', 'Ngô'].filter(x => x !== s2))
      words = [...a, s2, t]; truth = a.length === 2 && ANH_GIVEN.includes(a.join(' ')) ? { first: a.join(' '), middle: s2, last: t } : { first: a[1], middle: `${s2} ${a[0]}`, last: t }; break
    }
    case 'anhAfterVan': {
      // Văn / Thị + "Anh": tên một chữ "Anh" ("Nguyễn Văn Anh"), kể cả sau hai họ phổ biến ("Lê Nguyễn Thị Anh").
      const m = pick(['Văn', 'Thị'])
      if (chance(0.35)) {
        const s1 = strong(); const s2 = pick(STRONG.filter(x => x !== s1 && !['Ng', 'Tr'].includes(x)))
        words = [s1, s2, m, 'Anh']; truth = { last: s1, middle: `${s2} ${m}`, first: 'Anh' }
      } else { words = [surname, m, 'Anh']; truth = { last: surname, middle: m, first: 'Anh' } }
      break
    }
  }
  let text = words.join(' ')
  const all = text.split(' ')
  // Họ yếu đứng đầu tên hai từ: luật chủ ý giữ nguyên cả tên ("Mai Anh").
  if ((form === 'vn2' || ((form === 'placeTail' || form === 'momTail') && truth.last && !truth.middle)) && ['Mai', 'Hoàng', 'Lâm', 'Hà', 'Châu', 'Tô', 'Cao', 'Lương', 'Kiều', 'Đào', 'Dương'].includes(surname)) limit = 'họ yếu, tên 2 từ'
  // Tên đứng đầu cũng là họ: "Hồ Trần" không phân biệt được thứ tự.
  if (form.startsWith('west') && words.length >= 2 && ['Hồ', 'Lý', 'Lâm', 'Mai', 'Hà', 'Châu', 'Phương', 'Giang', 'Hoàng', 'Dương', 'Lương', 'Tô', 'Cao', 'Kiều', 'Đào', 'Quách', 'Tạ', 'Lưu'].some(s => s === all[0])) limit = 'tên đứng đầu trùng họ'
  if ((form === 'vn3' || form === 'vn4') && all.length > 5) limit = 'quá 5 từ'
  // Tên tỉnh ở cuối chỉ bỏ khi phần trước nó từ 1 tới 3 từ ("Lê Quốc Đức Anh Hà Nội" giữ nguyên).
  if (form === 'placeTail' && all.length - words[words.length - 1].split(' ').length > 3) limit = 'quá 3 từ trước tên tỉnh'
  if (form === 'momTail' && all.indexOf('Mẹ') > 3) limit = 'quá 3 từ trước chữ Mẹ'
  // Họ yếu + tên đệm trùng họ phổ biến... không có; tên đệm "Hoàng" + tên: vẫn đúng.
  return { text, truth, form, limit }
}

/** Biến đổi giữ nguyên đáp án. Trả [text, mô tả biến đổi]. */
function decorate(text, truth) {
  const applied = []
  let out = text
  let t = { ...truth }
  if (chance(0.15)) { out = stripMarks(out); t = { first: stripMarks(t.first), middle: stripMarks(t.middle), last: stripMarks(t.last) }; applied.push('bỏ dấu') }
  if (!applied.includes('bỏ dấu') && chance(0.05)) {
    // Bỏ dấu riêng chữ đầu ("Nguyen Thị Hằng"): chữ đầu thuộc Họ (thứ tự Việt), Tên đệm hoặc Tên (thứ tự Tây).
    const words = out.split(' '); const bare = stripMarks(words[0])
    if (bare !== words[0]) {
      // Chữ đầu có thể nằm giữa phần Tên đệm ("Ngọc Diệp Nguyễn Thị": Ngọc thuộc "Thị Ngọc"): tìm đúng chữ trong từng phần.
      const key = t.last && out.startsWith(`${t.last} `) ? 'last' : t.middle && out.startsWith(`${t.middle} `) ? 'middle'
        : t.first && out.startsWith(`${t.first} `) ? 'first' : ['middle', 'first', 'last'].find(k => t[k].split(' ').includes(words[0])) || 'first'
      const part = t[key].split(' '); const at = Math.max(0, part.indexOf(words[0])); part[at] = stripMarks(part[at]); t = { ...t, [key]: part.join(' ') }
      words[0] = bare; out = words.join(' '); applied.push('bỏ dấu chữ đầu')
    }
  }
  if (chance(0.08)) { out = out.toLocaleUpperCase('vi-VN'); applied.push('HOA') } else if (chance(0.06)) { out = out.toLocaleLowerCase('vi-VN'); applied.push('thường') } else if (chance(0.08)) {
    const words = out.split(' '); const i = Math.floor(rnd() * words.length); const up = chance(0.5)
    words[i] = up ? words[i].toLocaleUpperCase('vi-VN') : words[i].toLocaleLowerCase('vi-VN'); out = words.join(' '); applied.push(up ? 'một từ HOA' : 'một từ thường')
  }
  if (t.last && chance(0.05)) {
    // Chữ cuối kéo dài ("Yếnn", "LINHHH"): tên có họ vẫn tách như tên gốc.
    const words = out.split(' ')
    const lastChar = w => Array.from(w).pop() || ''
    const can = words.map((w, i) => i).filter(i => {
      const w = words[i]; const c = lastChar(w)
      return Array.from(w).length >= 2 && /\p{L}/u.test(c) && oracleSyllable(w) && !oracleSyllable(w + c) && !O.notElongated.has((w + c).toLocaleLowerCase('vi-VN'))
    })
    if (can.length) {
      const i = pick(can); const c = lastChar(words[i])
      // Nguyên âm có dấu thanh cuối từ đôi khi kéo dài bằng chính nó không dấu ("Tú" -> "Túuu").
      const plain = oracleNoTone(c)
      const add = plain !== c.toLocaleLowerCase('vi-VN') && chance(0.5) ? plain : c
      words[i] = words[i] + add + (chance(0.3) ? add : ''); out = words.join(' '); applied.push('kéo dài chữ cuối')
    }
  }
  if (chance(0.1)) { const h = pick(HONORIFIC); out = `${h} ${out}`; applied.push(`danh xưng ${h}`) } else if (chance(0.04)) { const h = pick(HONORIFIC); out = `${h} ${pick(['-', '|', '–'])} ${out}`; applied.push(`danh xưng gạch ${h}`) }
  if (chance(0.06)) { out = `${out} ${pick(TAGS)}`; applied.push('đuôi') }
  if (chance(0.05)) { if (chance(0.5)) { const j = pick(JOB_PREFIX); out = `${j} ${out}`; applied.push(`nghề đầu ${j}`) } else { const j = pick(JOB_SUFFIX); out = `${out} ${j}`; applied.push(`nghề cuối ${j}`) } }
  if (chance(0.08)) { out = `${out}${pick(NOTES)}`; applied.push('ghi chú') }
  if (chance(0.06)) { out = `${out}${pick(NUMBERS)}`; applied.push('số cuối') }
  if (chance(0.08)) { out = chance(0.5) ? `${out} ${pick(EMOJI)}` : `${pick(EMOJI)} ${out}`; applied.push('emoji') }
  if (chance(0.04)) { const z = pick(ZW); const words = out.split(' '); const i = Math.floor(rnd() * words.length); const w = words[i]; const k = 1 + Math.floor(rnd() * Math.max(1, w.length - 1)); words[i] = w.slice(0, k) + z + w.slice(k); out = words.join(' '); applied.push('ký tự 0 rộng') }
  if (chance(0.06)) { out = out.replace(/ /g, () => pick(['  ', '\t', ' ', ' '])); applied.push('khoảng trắng') }
  if (chance(0.05)) { out = `  ${out}  `; applied.push('cách đầu cuối') }
  if (chance(0.04)) { out = `${out}.`; applied.push('dấu chấm cuối') }
  if (/[Đđ]/.test(out) && chance(0.08)) { out = out.replace(/Đ/g, '\u00d0').replace(/đ/g, '\u00f0'); applied.push('Ð thay Đ') }
  if (chance(0.05)) { out = out.normalize('NFD'); applied.push('NFD') }
  return { text: out, truth: t, applied }
}

const PLACES = ['Hà Nội', 'Sài Gòn', 'Đà Nẵng', 'Hải Phòng', 'Quảng Ninh', 'Bắc Ninh', 'Hưng Yên', 'Vũng Tàu', 'Bà Rịa Vũng Tàu', 'Hồ Chí Minh', 'Cần Thơ', 'Hạ Long', 'Đồng Tháp', 'Bến Tre']
const JUNK_PIECES = ['\u0000', '\ufeff', '\u202e', '\u200f', '\u0301\u0301\u0301', '�', '\n', '\r\n', '\t', '#{FIRST_NAME}', '#{LAST_NAME}', '$&', '$1',
  '\\', '((', '))', ')', '(', '[', ']', '{', '}', '-', '|', '/', '_', ',', ';', ':', '...', '?', '??', "'", '’', '"', '<b>', '&amp;', '𝐋𝐚𝐧',
  'Ｌａｎ', 'Nguуễn', '王', 'สมชาย', 'Иван', '🇻🇳', '👨\u200d👩\u200d👧', '❤\ufe0f', '0', '0912345678', 'abc@gmail.com', 'https://zalo.me/g/abc', 'A', 'Y', 'ý',
  'Nguyễn', 'Văn', 'Thị', 'An', 'Anh', 'Shop', 'HN', 'Mr', 'Chị', 'Em', ' ', '  ', 'Ông', 'Khách hàng', 'Người dùng Facebook', 'Tài khoản bị khóa', 'Tài khoản ngừng hoạt động', 'Xây dựng', 'Việt Nam']
function makeJunk() {
  const kind = rnd()
  if (kind < 0.05) return pick([null, undefined, 0, 12345, true, {}, [], ['Nguyễn Văn An'], { name: 'x' }, NaN, -1, 1e21, Symbol.iterator.toString()])
  if (kind < 0.08) return pick(['a', 'Nguyễn ', ' '.repeat(5000), 'Nguyễn '.repeat(3000), '('.repeat(2000) + 'An', 'A '.repeat(4000), '\u0301'.repeat(3000), '-'.repeat(3000) + ' x', 'Lan' + '\u200b'.repeat(2000)])
  const count = 1 + Math.floor(rnd() * 7)
  let out = ''
  for (let i = 0; i < count; i++) out += (chance(0.6) ? ' ' : '') + pick(JUNK_PIECES)
  return out
}

// ---------------------------------------------------------------------------------------------------------------- bộ đọc độc lập theo luật mục 3.1
// Viết lại từ câu chữ của luật (không chép code). Danh sách họ / từ là dữ liệu nên đọc từ mã nguồn.
const SOURCE = fs.readFileSync(path.join(ROOT, 'src/shared/personName.ts'), 'utf8')
const listFrom = (name) => {
  const m = SOURCE.match(new RegExp(`const ${name} = ([\\s\\S]*?)\\n(?:const|/\\*\\*|export|//)`))
  // eslint-disable-next-line no-new-func
  return new Function(`return ${m[1]}`)()
}
const O = {
  surnames: listFrom('SURNAMES'), compound: listFrom('COMPOUND_SURNAMES'), strong: listFrom('STRONG_SURNAMES'), strongGiven: listFrom('STRONG_ALSO_GIVEN'), unmarkedAmbiguous: listFrom('UNMARKED_AMBIGUOUS_SURNAMES'), unmarkedMiddleGiven: listFrom('UNMARKED_MIDDLE_GIVEN_SURNAMES'), givenLike: listFrom('GIVEN_LIKE_SURNAMES'), femaleGiven: listFrom('FEMALE_GIVEN_SURNAMES'), notGivenSurnames: listFrom('NOT_GIVEN_SURNAMES'), unmarkedHead: listFrom('UNMARKED_HEAD_SURNAMES'), abbr: listFrom('SURNAME_ABBREVIATIONS'), weak: listFrom('WEAK_SURNAMES'),
  western: listFrom('WESTERN_MIDDLE'), twoWordLast: listFrom('TWO_WORD_GIVEN_LAST'), honorifics: listFrom('HONORIFICS'), midHonorifics: listFrom('MID_HONORIFICS'), titles: listFrom('JOB_TITLES'), notTitles: listFrom('NOT_JOB_TITLES'), headOnlyTitles: listFrom('HEAD_ONLY_TITLES'), tags: listFrom('TRAILING_TAGS'), unmarkedTags: listFrom('UNMARKED_TRAILING_TAGS'),
  business: listFrom('BUSINESS_WORDS'), placeholder: listFrom('PLACEHOLDER_NAME'), places: listFrom('PLACE_TAILS'), unmarkedPlaces: listFrom('UNMARKED_PLACE_TAILS'), notGivenSingle: listFrom('NOT_GIVEN_SINGLE'), notElongated: listFrom('NOT_ELONGATED')
}
/** Âm tiết tiếng Việt viết không dấu, viết lại theo cấu tạo (phụ âm đầu, âm đệm, nguyên âm, phụ âm cuối). */
function oracleSyllable(word) {
  const w = stripMarks(word).toLowerCase()
  const initials = ['ngh', 'ng', 'nh', 'ch', 'gh', 'gi', 'kh', 'ph', 'qu', 'th', 'tr', 'dz', 'b', 'c', 'd', 'g', 'h', 'k', 'l', 'm', 'n', 'p', 'r', 's', 't', 'v', 'x', '']
  const finals = ['ch', 'ng', 'nh', 'c', 'm', 'n', 'p', 't', '']
  const vowels = new Set(['uye', 'uya', 'uyu', 'ieu', 'yeu', 'uoi', 'uou', 'oai', 'oay', 'oao', 'oeo', 'uay', 'ia', 'ie', 'ye', 'ua', 'uo', 'ue', 'uy', 'ai', 'ao',
    'au', 'ay', 'eo', 'eu', 'iu', 'oa', 'oe', 'oi', 'ui', 'ou', 'uu', 'a', 'e', 'i', 'o', 'u', 'y'])
  for (const i of initials) {
    if (!w.startsWith(i)) continue
    for (const f of finals) {
      if (!w.endsWith(f) || w.length < i.length + f.length) continue
      if (vowels.has(w.slice(i.length, w.length - f.length))) return true
    }
  }
  return false
}
/** Ký tự ẩn theo luật 1a: định dạng (Cf), chọn biến thể, khoảng trắng Hangul, dấu phụ của ký hiệu. */
function oracleInvisible(ch) {
  const cp = ch.codePointAt(0)
  return /\p{Cf}/u.test(ch) || /\p{Variation_Selector}/u.test(ch) || [0x34f, 0x115f, 0x1160, 0x17b4, 0x17b5, 0x3164, 0xffa0].includes(cp) || (cp >= 0x20d0 && cp <= 0x20ff)
}
function oracleClean(raw) {
  let text = (typeof raw === 'string' ? raw : raw == null ? '' : String(raw)).normalize('NFC')
  // Ð / ð (eth) gõ thay Đ / đ.
  text = Array.from(text).map(ch => (ch === '\u00d0' ? '\u0110' : ch === '\u00f0' ? '\u0111' : ch)).join('')
  // a. ký tự ẩn xoá hẳn; b. nháy cong thành '; c. bỏ link, email.
  text = Array.from(text).filter(ch => !oracleInvisible(ch)).map(ch => ('‘’ʼ´`'.includes(ch) ? "'" : ch)).join('')
  text = text.split(/(\s+)/).map(tok => (/:\/\//.test(tok) || /^www\./i.test(tok) || /^\S+@\S+\.\S+$/.test(tok) ? ' ' : tok)).join('')
  // d. ngoặc (lồng nhau): bỏ từ trong ra ngoài.
  for (let k = 0; k < 4; k++) {
    let changed = false
    for (const [o, c] of [['(', ')'], ['[', ']'], ['{', '}']]) {
      let out = ''; let i = 0
      while (i < text.length) {
        if (text[i] === o) {
          let j = i + 1
          while (j < text.length && text[j] !== o && text[j] !== c) j++
          if (j < text.length && text[j] === c) { out += ' '; i = j + 1; changed = true; continue }
        }
        out += text[i]; i++
      }
      text = out
    }
    if (!changed) break
  }
  // e. cắt ở dấu phân cách, lấy đoạn đầu có chữ cái.
  const keep = t => Array.from(t).map(ch => (/[\p{L}\p{M}\p{N}\s'.?]/u.test(ch) ? ch : ' ')).join('')
  const pieces = text.split(/\s[-|–—_/]\s|\s?\|\s?|[,;]/)
  // Đoạn chỉ có danh xưng / chức danh nghề ("A - Thanh Hằng", "BS - Hoa") bỏ qua, lấy đoạn có chữ kế tiếp.
  const titleOnly = piece => {
    const ws = keep(piece).split(/\s+/).filter(Boolean).map(w => w.toLocaleLowerCase('vi-VN').split('.').join(''))
    let i = 0
    while (i < ws.length) {
      let n = 0
      for (const k of [3, 2, 1]) if (!n && i + k <= ws.length && oracleIsTitle(ws.slice(i, i + k).join(' '))) n = k
      if (!n && O.honorifics.has(ws[i])) n = 1
      if (!n) return false
      i += n
    }
    return true
  }
  text = pieces.find(piece => /\p{L}/u.test(keep(piece)) && !titleOnly(piece)) ?? pieces.find(piece => /\p{L}/u.test(keep(piece))) ?? pieces[0] ?? ''
  // f. chỉ giữ chữ / số / dấu cách / ' . ?; bỏ dấu phụ đứng lẻ.
  const chars = Array.from(keep(text))
  text = chars.filter((ch, k) => {
    if (!/\p{M}/u.test(ch)) return true
    let b = k - 1
    while (b >= 0 && /\p{M}/u.test(chars[b])) b--
    return b >= 0 && /\p{L}/u.test(chars[b])
  }).join('')
  // g. bỏ ' . ở hai đầu từ, bỏ từ không có chữ / số.
  // g. bỏ ' . ở hai đầu từ, trừ dấu chấm sau một chữ cái viết tắt ("V.").
  // Dấu nháy sau một chữ cái cũng giữ (tên Ê Đê "H' Ya").
  const ws = text.split(/\s+/).map(w => { const b = w.replace(/^['.]+/, '').replace(/['.]+$/, ''); if ([...b].length !== 1 || !/\p{L}/u.test(b)) return b; return w.endsWith('.') ? b + '.' : w.endsWith("'") ? b + "'" : b }).filter(w => /[\p{L}\p{N}]/u.test(w))
  return ws.join(' ')
}
/** Chức danh nghề: khớp bỏ dấu, trừ cụm có dấu là tên / từ khác ("Diệu Dương"). */
const oracleIsTitle = part => O.titles.has(stripMarks(part).toLowerCase().split('.').join('')) && !O.notTitles.has(part.toLocaleLowerCase('vi-VN').split('.').join(''))
// Bỏ dấu thanh (huyền, sắc, ngã, hỏi, nặng), giữ dấu chữ (ư, ơ, â, ă, ê, ô): "ú" -> u, "ữ" -> ư.
const oracleNoTone = c => c.normalize('NFD').replace(/[\u0300\u0301\u0303\u0309\u0323]/gu, '').normalize('NFC').toLocaleLowerCase('vi-VN')
function oracleSplit(raw, assumeMarked = false) {
  const cleaned = oracleClean(raw)
  // 2. Tên giữ chỗ.
  if (!/\p{L}/u.test(cleaned) || O.placeholder.test(stripMarks(cleaned).toLowerCase())) return { first: '', middle: '', last: '', kind: 'empty' }
  // 3. Bỏ phần thừa ở hai đầu.
  let words = cleaned.split(' ')
  const num = w => !/\p{L}/u.test(w)
  // Chức danh nghề (đọc từ nguồn): khớp cụm 3, 2, 1 từ ở đầu / cuối, chừa ít nhất một từ.
  const titleLen = (ws, atEnd) => {
    for (const n of [3, 2, 1]) {
      if (ws.length <= n) continue
      const part = atEnd ? ws.slice(ws.length - n) : ws.slice(0, n)
      const key = stripMarks(part.join(' ')).toLowerCase().split('.').join('')
      if (oracleIsTitle(part.join(' ')) && !(atEnd && O.headOnlyTitles.has(key))) return n
    }
    return 0
  }
  let again = true
  while (again) {
    again = false
    while (words.length > 1 && (O.tags.has(stripMarks(words[words.length - 1]).toLowerCase()) || O.unmarkedTags.has(words[words.length - 1].toLocaleLowerCase('vi')) || num(words[words.length - 1]))) { words = words.slice(0, -1); again = true }
    for (let n = titleLen(words, true); n; n = titleLen(words, true)) { words = words.slice(0, -n); again = true }
    while (words.length > 1) {
      const t = titleLen(words, false)
      if (t) { words = words.slice(t); again = true; continue }
      const h = words[0].toLocaleLowerCase('vi-VN').split('.').join(''); const nx = words[1].toLocaleLowerCase('vi-VN').split('.').join('').split("'").join('')
      if (!((O.honorifics.has(h) && (nx.length > 1 || O.honorifics.has(nx))) || num(words[0]))) break
      words = words.slice(1); again = true
    }
  }
  // 3a. "Ý" / "Y" đứng cuối là tên một chữ, không phải chữ viết tắt: bỏ dấu chấm.
  if (['Y.', 'Ý.', 'y.', 'ý.'].includes(words[words.length - 1])) words[words.length - 1] = words[words.length - 1].slice(0, -1)
  // 3a2. Chữ cuối kéo dài ("Yếnn", "Linhh"): từ không phải âm tiết, bỏ các chữ lặp ở cuối thì thành âm tiết từ 2 chữ cái (không phải "Lee",
  // "Boo"...); tách bản đã bỏ, chỉ nhận khi ra tên có họ.
  {
    const shrink = w => {
      if (O.notElongated.has(w.toLocaleLowerCase('vi-VN'))) return w
      // Bỏ từng chữ lặp ở cuối, lấy âm tiết dài nhất ("Huuu" -> Huu, không phải Hu).
      const chars = Array.from(w)
      const low = i => (chars[i] || '').toLocaleLowerCase('vi-VN')
      const lastLow = low(chars.length - 1)
      if (!/\p{L}/u.test(lastLow)) return w
      let start = chars.length - 1
      while (start > 0 && low(start - 1) === lastLow) start -= 1
      // Nguyên âm không dấu thanh lặp sau chính nó có dấu thanh ("Túuuu", "Thịi"): bỏ cả dãy lặp, ra "Tú", "Thị".
      const prev = low(start - 1)
      if (start >= 2 && prev !== lastLow && oracleNoTone(prev) === lastLow) {
        const toned = chars.slice(0, start).join('')
        return oracleSyllable(toned) ? toned : w
      }
      if (oracleSyllable(w)) return w
      for (let n = chars.length - 1; n >= Math.max(2, start + 1); n -= 1) {
        const short = chars.slice(0, n).join('')
        if (oracleSyllable(short)) return short
      }
      return w
    }
    const shrunk = words.map(shrink)
    if (shrunk.some((w, i) => w !== words[i])) {
      const r = oracleSplit(shrunk.join(' '), assumeMarked)
      if (r.kind === 'surname_first' || r.kind === 'surname_last') return r
    }
  }
  // 3b. Tên tỉnh / thành phố ở cuối (3 rồi 2 từ, lặp; chữ thường có dấu, tên trong UNMARKED_PLACE_TAILS nhận cả không dấu): tách phần còn lại
  // (1 tới 3 từ), chỉ nhận khi ra tên người: có họ, hoặc một âm tiết không nằm trong NOT_GIVEN_SINGLE. Còn lại một họ phổ biến thì không bỏ.
  // Có tên tỉnh mà phần trước không nhận ra tên người: giữ cả tên (sau bước đổi hoa / thường).
  let placeUnparsed = false
  {
    let end = words.length
    for (let found = true; found;) {
      found = false
      for (const n of [3, 2]) {
        if (end - n < 1) continue
        const part = words.slice(end - n, end).join(' ')
        const key = part.toLocaleLowerCase('vi-VN')
        if (O.places.has(key) || (stripMarks(part) === part && O.unmarkedPlaces.has(key))) { end -= n; found = true; break }
      }
    }
    const rest = words.slice(0, end)
    // Một họ phổ biến còn lại một mình không bỏ tỉnh: so có dấu; chữ viết không dấu thì so không dấu, trừ Trịnh ("Trinh" là tên).
    const strongAlone = rest.length === 1 && O.strong.some(x => x.toLocaleLowerCase('vi-VN') === rest[0].toLocaleLowerCase('vi-VN')
      || (stripMarks(rest[0]) === rest[0] && x !== 'Trịnh' && stripMarks(x).toLowerCase() === rest[0].toLowerCase()))
    if (end < words.length && rest.length <= 3 && !strongAlone) {
      let r = oracleSplit(rest.join(' '), assumeMarked)
      // Phần trước không dấu, tên tỉnh có dấu: thử so họ như tên có dấu, chỉ nhận khi ra tên có họ.
      const restJoined = rest.join(' '); const placeJoined = words.slice(end).join(' ')
      if (!r.kind.startsWith('surname') && !assumeMarked && stripMarks(restJoined) === restJoined && stripMarks(placeJoined) !== placeJoined) {
        const m = oracleSplit(restJoined, true); if (m.kind.startsWith('surname')) r = m
      }
      if (r.kind === 'surname_first' || r.kind === 'surname_last') return r
      if (r.kind === 'single' && oracleSyllable(r.first) && !O.notGivenSingle.has(r.first.toLocaleLowerCase('vi-VN'))) return r
      placeUnparsed = true
    }
  }
  const text = words.join(' ')
  const whole = t => ({ first: t, middle: '', last: '', kind: 'kept_whole' })
  // 4. Giữ nguyên cả tên.
  if (/\d/.test(text)) return whole(text)
  if (text.includes('?')) return whole(text)
  if (Array.from(stripMarks(text)).some(ch => !/[\p{Script=Latin}\s'.]/u.test(ch))) return whole(text)
  // "Việt Nam" là hai từ cuối, từ đầu là họ: tên người, chỉ xét chữ kinh doanh ở phần trước.
  // ... hoặc ba từ "Việt Nam <họ phổ biến>" (thứ tự Tây).
  const pl = w => stripMarks(w).toLowerCase()
  const vnTail = words.length >= 3 && O.surnames.map(pl).includes(pl(words[0])) && pl(words.slice(-2).join(' ')) === 'viet nam'
  const vnHead = words.length === 3 && pl(words.slice(0, 2).join(' ')) === 'viet nam' && O.strong.map(pl).includes(pl(words[2]))
  const vnAfterSurname = !vnTail && !vnHead && words.length >= 4 && O.surnames.map(pl).includes(pl(words[0])) && pl(words.slice(1, 3).join(' ')) === 'viet nam'
  // ... hoặc "Văn Hóa" ngay sau họ ("Nguyễn Văn Hóa"): tên người, bỏ hai chữ đó khi xét chữ kinh doanh.
  const vanHoa = !vnTail && !vnHead && !vnAfterSurname && words.length >= 3 && O.surnames.some(x => stripMarks(words[0]) === words[0] ? pl(x) === pl(words[0]) : x.toLocaleLowerCase('vi-VN') === words[0].toLocaleLowerCase('vi-VN')) && pl(words.slice(1, 3).join(' ')) === 'van hoa'
  if (O.business.test(vnTail ? words.slice(0, -2).join(' ') : vnHead ? words[2] : (vnAfterSurname || vanHoa) ? [words[0], ...words.slice(3)].join(' ') : text)) return whole(text)
  // 4c. Một chữ không nguyên âm (viết tắt): giữ nguyên.
  if (words.length === 1 && !/[aeiouy]/i.test(stripMarks(words[0]))) return whole(text)
  // 5. Viết hoa / thường hết thì đổi về hoa chữ đầu.
  const allUpper = words.every(w => w === w.toLocaleUpperCase('vi-VN')); const allLower = words.every(w => w === w.toLocaleLowerCase('vi-VN'))
  if (allUpper || allLower) words = words.map(w => w.charAt(0).toLocaleUpperCase('vi-VN') + w.slice(1).toLocaleLowerCase('vi-VN'))
  const joined = words.join(' ')
  if (placeUnparsed) return whole(joined)
  // "Mẹ" giữa tên (ghi chú "mẹ bé ..."): phần trước "Mẹ" (1 tới 3 từ) ra tên có họ thì lấy phần đó, không thì giữ cả tên.
  const mom = words.findIndex((w, i) => i > 0 && w.toLocaleLowerCase('vi-VN') === 'mẹ')
  if (mom > 0) {
    const part = words.slice(0, mom).join(' ')
    let r = mom <= 3 ? oracleSplit(part, assumeMarked) : null
    // Phần trước "Mẹ" viết không dấu: "Mẹ" có dấu nên so họ như tên có dấu ("Phan Trinh Mẹ Bin" -> Trinh).
    if (r && !r.kind.startsWith('surname') && !assumeMarked && stripMarks(part) === part) {
      const m = oracleSplit(part, true)
      if (m.kind.startsWith('surname')) r = m
    }
    return r && r.kind.startsWith('surname') ? r : whole(joined)
  }
  // 5. Một từ.
  if (words.length === 1) return { first: words[0], middle: '', last: '', kind: 'single' }
  if (words.length > 5) return whole(joined)
  if (words.some(w => { const bare = w.replace(/['.]/g, ''); return bare.length === 1 && !['y', 'ý'].includes(bare.toLocaleLowerCase('vi-VN')) })) return whole(joined)
  // Danh xưng (chị / chú / bác / cô) ở giữa tên: ghi chú, không tách.
  if (words.slice(1).some(w => O.midHonorifics.has(w.toLocaleLowerCase('vi-VN')))) return whole(joined)
  // 9. So họ có dấu khi tên có dấu.
  const marked = assumeMarked || stripMarks(joined) !== joined
  const eq = (a, b) => (marked ? a.toLocaleLowerCase('vi-VN') === b.toLocaleLowerCase('vi-VN') : stripMarks(a).toLowerCase() === stripMarks(b).toLowerCase())
  const isIn = (w, list) => list.some(x => eq(w, x))
  // 11. Tên đã tách (có họ): từ viết thường hết, hoặc HOA hết mà dài từ 2 ký tự, đổi về hoa chữ đầu.
  const fixWord = w => {
    const lo = w.toLocaleLowerCase('vi-VN'); const up = w.toLocaleUpperCase('vi-VN')
    return w && (w === lo || (Array.from(w).length > 1 && w === up)) ? lo.charAt(0).toLocaleUpperCase('vi-VN') + lo.slice(1) : w
  }
  const fixed = r => ({ ...r, first: r.first.split(' ').map(fixWord).join(' '), middle: r.middle.split(' ').map(fixWord).join(' '), last: r.last.split(' ').map(fixWord).join(' ') })
  const surnameFirst = n => {
    const rest = words.slice(n)
    let take = 1
    // Văn / Thị ngay trước "Anh" không thuộc tên: luôn đúng khi có dấu, không dấu chỉ khi ngay sau họ ("Van" có thể là Vân).
    if (rest.length >= 2 && isIn(rest[rest.length - 1], O.twoWordLast) && !((rest.length === 2 || marked) && isIn(rest[rest.length - 2], O.western))) take = 2
    return fixed({ last: words.slice(0, n).join(' '), middle: rest.slice(0, rest.length - take).join(' '), first: rest.slice(rest.length - take).join(' '), kind: 'surname_first' })
  }
  // 6. Họ kép.
  for (const c of O.compound) {
    const parts = c.split(' ')
    if (words.length > parts.length && parts.every((p, i) => eq(words[i], p))) return surnameFirst(parts.length)
  }
  // 7. Họ đứng cuối.
  const n = words.length
  // 9a. Họ phổ biến (và Hoang / Duong / Ho, trừ Trịnh) viết không dấu đứng đầu tên có dấu: so không dấu cho riêng chữ đầu.
  const looseHead = marked && stripMarks(words[0]) === words[0] && O.strong.concat(O.unmarkedHead).some(x => x !== 'Trịnh' && stripMarks(x).toLowerCase() === words[0].toLowerCase())
  const headIn = list => (looseHead ? list.some(x => stripMarks(x).toLowerCase() === words[0].toLowerCase()) : isIn(words[0], list))
  // 7a. Họ (không phải họ yếu) + Văn / Thị + họ cũng làm tên: thứ tự Việt ("Tạ Văn Đoàn").
  const vnOrder = n === 3 && isIn(words[1], O.western) && headIn(O.surnames) && !headIn(O.weak) && !isIn(words[2], O.notGivenSurnames)
  // 7d. Họ (không phải họ hay làm tên, Kim, Mai) + chữ giữa (không phải Anh) + họ cũng làm tên ("Lý Hoàng Vũ"): thứ tự Việt.
  const vuOrder = n === 3 && isIn(words[2], O.strongGiven) && headIn(O.surnames) && !headIn(O.givenLike) && !headIn(O.femaleGiven) && !isIn(words[1], O.twoWordLast)
  if (n <= 3 && isIn(words[n - 1], O.strong) && !headIn(O.strong) && !vnOrder && !vuOrder) {
    const r = westOrder()
    // 7c. Tên có chữ không nguyên âm (viết tắt): không tách.
    return r.first.split(' ').every(w => /[aeiouy]/i.test(stripMarks(w))) ? r : { first: joined, middle: '', last: '', kind: 'no_surname' }
  }
  function westOrder() {
    if (n === 2) return fixed({ first: words[0], middle: '', last: words[1], kind: 'surname_last' })
    if (isIn(words[1], O.western)) return fixed({ first: words[0], middle: words[1], last: words[2], kind: 'surname_last' })
    if (isIn(words[1], O.twoWordLast)) return fixed({ first: `${words[0]} ${words[1]}`, middle: '', last: words[2], kind: 'surname_last' })
    // 7b. Chữ giữa cũng là họ phổ biến (không phải họ hay làm tên; tên không dấu thì không phải họ trùng tên hay gặp): tên là chữ đầu.
    if (isIn(words[1], O.strong) && !isIn(words[1], O.strongGiven) && (marked || !isIn(words[1], O.unmarkedMiddleGiven))) return fixed({ first: words[0], middle: words[1], last: words[2], kind: 'surname_last' })
    return fixed({ first: words[1], middle: words[0], last: words[2], kind: 'surname_last' })
  }
  // 8a. Hai chữ đều là họ phổ biến, chữ sau không phải họ hay làm tên: không tách.
  if (n === 2 && headIn(O.strong) && isIn(words[1], O.strong) && !isIn(words[1], O.strongGiven)) return { first: joined, middle: '', last: '', kind: 'no_surname' }
  // 8f. Tên hai chữ viết trước họ, cuối là Văn / Thị ("Ngọc Diệp Nguyễn Thị" = Nguyễn Thị Ngọc Diệp): đảo lại rồi tách. Không dấu mà chữ đầu là họ
  // phổ biến, hoặc chữ thứ hai là Văn / Thị mà chữ đầu là họ: bỏ qua; có dấu mà chữ thứ hai là Văn / Thị: bỏ qua.
  if (n === 4 && isIn(words[2], O.surnames) && isIn(words[3], O.western) && !isIn(words[0], O.western)
    && (marked ? !isIn(words[1], O.western) : !headIn(O.strong) && !(isIn(words[1], O.western) && headIn(O.surnames))) && words.every(oracleSyllable)) {
    const r = oracleSplit([words[2], words[3], words[0], words[1]].join(' '), marked)
    if (r.kind === 'surname_first') return { ...r, kind: 'surname_last' }
  }
  // 8g. Văn / Thị đứng đầu, họ phổ biến (không hay làm tên) đứng cuối, tên 4 chữ ("Thị Lan Phương Nguyễn"): đưa họ lên đầu rồi tách. Bỏ qua
  // khi chữ thứ hai / ba là họ phổ biến, chữ thứ hai là Văn / Thị, có dấu mà chữ thứ ba là Văn / Thị, không dấu mà chữ thứ hai là Anh.
  if (n === 4 && isIn(words[0], O.western) && isIn(words[3], O.strong) && !isIn(words[3], O.strongGiven) && !isIn(words[1], O.strong)
    && !isIn(words[2], O.strong) && !isIn(words[1], O.western) && (marked ? !isIn(words[2], O.western) : !isIn(words[1], O.twoWordLast))
    && words.every(oracleSyllable)) {
    const r = oracleSplit([words[3], words[0], words[1], words[2]].join(' '), marked)
    if (r.kind === 'surname_first') return { ...r, kind: 'surname_last' }
  }
  // 8c. Tên đứng trước họ, ngay sau họ là Văn / Thị ("Hiền Trần Thị", "Hà Phạm Thị Thanh"). Tên 4 chữ: chữ đầu không phải họ, hoặc là họ
  // hiếm hay làm tên. Không dấu, chữ đầu là họ, chữ thứ hai là họ trùng tên đệm hay gặp: bỏ qua.
  const secondSure = marked || !isIn(words[1] || '', O.unmarkedMiddleGiven) || !headIn(O.surnames)
  // 8e. Tên gọi + họ tên đầy đủ, chữ đầu lặp đúng chữ cuối ("Minh Trần Đức Minh"); chữ đầu là họ phổ biến thì bỏ qua.
  if (n === 4 && words[0].toLocaleLowerCase('vi-VN') === words[3].toLocaleLowerCase('vi-VN') && isIn(words[1], O.strong) && secondSure
    && !headIn(O.strong) && words.every(oracleSyllable)) return fixed({ first: words[3], middle: words[2], last: words[1], kind: 'surname_first' })
  if ((n === 3 || (n === 4 && (!headIn(O.surnames) || headIn(O.givenLike)))) && isIn(words[1], O.strong) && isIn(words[2], O.western) && secondSure
    && !headIn(O.strong) && !isIn(words[0], O.western) && words.every(oracleSyllable)) return fixed({ first: words[0], middle: words.slice(2).join(' '), last: words[1], kind: 'surname_last' })
  // 8i. Có dấu, tên hai chữ rồi hai họ, họ cuối không làm tên ("Kim Loan Võ Nguyễn" = Nguyễn Võ Kim Loan): đảo lại rồi tách.
  if (n === 4 && marked && !headIn(O.strong) && isIn(words[2], O.strong) && !isIn(words[2], O.strongGiven) && isIn(words[3], O.notGivenSurnames)
    && !isIn(words[1], O.strong) && !isIn(words[0], O.western) && !isIn(words[1], O.western) && words.every(oracleSyllable)) {
    const r = oracleSplit([words[3], words[2], words[0], words[1]].join(' '), marked)
    if (r.kind === 'surname_first') return { ...r, kind: 'surname_last' }
  }
  // 8d. Họ hiếm hay làm tên + họ phổ biến + một chữ: tên đứng trước họ ("Hùng Trần Đức").
  if (n === 3 && headIn(O.givenLike) && isIn(words[1], O.strong) && secondSure && words.every(oracleSyllable)) return fixed({ first: words[0], middle: words[2], last: words[1], kind: 'surname_last' })
  // 8. Họ đứng đầu.
  // 8. Tên không dấu hai chữ: chữ đầu chỉ là họ khi là họ phổ biến (hoặc Hoang / Duong / Ho).
  if (headIn(O.surnames) && (!headIn(O.weak) || n >= 3) && (marked || n >= 3 || isIn(words[0], O.strong.concat(O.unmarkedHead)))) {
    // 8b. Từ 4 chữ, chữ cuối là họ không làm tên hoặc lặp đúng chữ đầu (họ đầu không phải họ yếu, chữ thứ hai không phải họ phổ biến),
    // chữ trước nó không phải họ phổ biến (không dấu: không phải họ trùng tên hay gặp): bỏ chữ cuối.
    const repeat = words[n - 1].toLocaleLowerCase('vi-VN') === words[0].toLocaleLowerCase('vi-VN') && !headIn(O.weak) && !isIn(words[1], O.strong)
    // Tên ba chữ: chữ cuối là họ không làm tên, chữ giữa không phải Văn / Thị, không phải họ phổ biến (trừ họ hay làm tên): bỏ chữ cuối.
    // 8h. Có dấu, chữ đầu và chữ giữa là họ phổ biến (chữ giữa không hay làm tên), chữ cuối là họ không làm tên: giữ cả tên.
    const extra = n >= 4 ? (isIn(words[n - 1], O.notGivenSurnames) || repeat) && !isIn(words[n - 2], O.strong)
      : n === 3 && isIn(words[2], O.notGivenSurnames) && !isIn(words[1], O.western) && (!isIn(words[1], O.strong) || isIn(words[1], O.strongGiven))
    if (marked && n === 3 && headIn(O.strong) && isIn(words[2], O.notGivenSurnames) && isIn(words[1], O.strong) && !isIn(words[1], O.strongGiven)) return { first: joined, middle: '', last: '', kind: 'no_surname' }
    if (extra && (marked || !isIn(words[n - 1], O.unmarkedAmbiguous))) words = words.slice(0, -1)
    return words.every((w, i) => oracleSyllable(w) || (i === 0 && O.abbr.some(x => stripMarks(x).toLowerCase() === stripMarks(w).toLowerCase()))) ? surnameFirst(1) : whole(joined)
  }
  // 9b. Chữ thứ hai là Văn / Thị (chỉ đứng sau họ), chữ cuối không phải họ phổ biến, mọi chữ là âm tiết: chữ đầu là họ.
  if (n >= 3 && isIn(words[1], O.western) && !isIn(words[n - 1], O.strong) && words.every(oracleSyllable)) return surnameFirst(1)
  // 10. Còn lại.
  return { first: joined, middle: '', last: '', kind: 'no_surname' }
}

// ---------------------------------------------------------------------------------------------------------------- kiểm tách tên
const KINDS = new Set(['empty', 'single', 'surname_first', 'surname_last', 'no_surname', 'kept_whole'])
const BAD_IN_PART = /[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\u00ad\ufe00-\ufe0f]/
const ORPHAN_MARK = /(^|[^\p{L}\p{M}])\p{M}/u
function checkSplit(label, raw, opts = {}) {
  let parts
  const t0 = process.hrtime.bigint()
  try { parts = main.name.splitPersonName(raw) } catch (error) { fail('S1 không được ném lỗi', `${label} ${show(String(raw).slice(0, 80))}: ${error.message}`); return null }
  let ms = Number(process.hrtime.bigint() - t0) / 1e6
  const size = typeof raw === 'string' ? raw.length : 0
  const limitMs = 30 + size / 500
  // Một lần đo có thể dính lúc máy khựng (dọn bộ nhớ, chạy hai lượt song song: vòng 52 có một tên 8 ký tự 55 ms, chạy riêng 3 ms).
  // Quá ngưỡng thì đo lại hai lần, lấy lần nhanh nhất: chuỗi gây quay lui thật thì lần nào cũng chậm nên vẫn bị bắt.
  for (let retry = 0; retry < 2 && ms >= limitMs; retry += 1) {
    const t1 = process.hrtime.bigint()
    try { main.name.splitPersonName(raw) } catch { break }
    ms = Math.min(ms, Number(process.hrtime.bigint() - t1) / 1e6)
  }
  expect('S10 thời gian tách tên', ms < limitMs, `${label} ${ms.toFixed(1)}ms cho ${size} ký tự`)
  const shape = parts && typeof parts.first === 'string' && typeof parts.middle === 'string' && typeof parts.last === 'string' && KINDS.has(parts.kind)
  expect('S1 khuôn kết quả', shape, `${label} ${show(parts)}`)
  if (!shape) return null
  const cleaned = main.name.cleanPersonName(raw)
  expect('S3 có chữ thì có Tên', (parts.first !== '') === (parts.kind !== 'empty'), `${label} ${show(raw)} -> ${show(parts)}`)
  for (const key of ['first', 'middle', 'last']) {
    const value = parts[key]
    const clean = value === value.trim() && !/\s{2}/.test(value) && !BAD_IN_PART.test(value) && !value.includes('#{') && !ORPHAN_MARK.test(value)
      && !/(^|\s)['.]+(\s|$)/.test(value)
    expect('S4 phần tên sạch (không cách thừa, ký tự ẩn, dấu rời, biến)', clean, `${label} ${key}=${show(value)} từ ${show(raw)}`)
  }
  if (['kept_whole', 'no_surname', 'single', 'empty'].includes(parts.kind)) {
    expect('S5 không tách thì Họ / Tên đệm trống', !parts.middle && !parts.last, `${label} ${show(parts)}`)
  }
  // S2: mọi từ của kết quả lấy từ tên đã làm sạch.
  // "Ý." / "Y." cuối tên ra Tên "Ý" / "Y" (bỏ dấu chấm), không phải thêm chữ. Từ kéo dài chữ cuối ("Yếnn") ra từ đã bỏ chữ lặp ("Yến").
  const pool = fold(cleaned).split(' ').map(w => (/^[yý]\.$/.test(w) ? w.slice(0, -1) : w))
  const used = [parts.last, parts.middle, parts.first].join(' ').split(' ').filter(Boolean).map(fold)
  if (parts.kind !== 'kept_whole' && parts.kind !== 'no_surname') {
    const left = pool.slice()
    const fromPool = (w, p) => {
      if (p === w) return true
      const c = Array.from(w).pop()
      const plain = c ? oracleNoTone(c) : ''
      return Boolean(c) && p.startsWith(w) && Array.from(p.slice(w.length)).every(x => x === c || x === plain)
    }
    const ok = used.every(w => {
      const i = left.findIndex(p => p === w) >= 0 ? left.findIndex(p => p === w) : left.findIndex(p => fromPool(w, p))
      if (i < 0) return false
      left.splice(i, 1); return true
    })
    expect('S2 không tự thêm chữ', ok, `${label} ${show(raw)} -> ${show(parts)}`)
  }
  // Bỏ qua tên tách ra không dấu mà tên gốc có dấu: tách lại thì mất tên tỉnh có dấu đi kèm ("Phan Trinh Sài Gòn" -> Phan / Trinh).
  const resultWords = [parts.last, parts.middle, parts.first].filter(Boolean).join(' ')
  if (parts.kind === 'surname_first' && !(stripMarks(resultWords) === resultWords && stripMarks(cleaned) !== cleaned)) {
    const words = resultWords
    const again = main.name.splitPersonName(words)
    expect('S9 tách lại kết quả ra như cũ', partsKey(again) === partsKey(parts), `${label} ${show(raw)} -> ${show(parts)} -> ${show(again)}`)
  }
  // S6–S8: biến đổi không đổi nghĩa.
  if (typeof raw === 'string' && raw.length < 300 && !opts.noVariants) {
    const variants = [
      ['NFD', raw.normalize('NFD')],
      ['Ð thay Đ', raw.replace(/Đ/g, '\u00d0').replace(/đ/g, '\u00f0')],
      ['khoảng trắng', raw.replace(/ /g, '  \t')],
      ['NBSP', raw.replace(/ /g, ' ')],
      ['ký tự 0 rộng', raw.replace(/(\p{L})(\p{L})/u, `$1${pick(ZW)}$2`)],
      ['emoji cuối', `${raw} ${pick(EMOJI)}`],
      ['emoji đầu', `${pick(EMOJI)} ${raw}`]
    ]
    for (const [name, variant] of variants) {
      const other = main.name.splitPersonName(variant)
      const same = partsKey(other) === partsKey(parts)
      expect(`S6 biến đổi không đổi kết quả (${name})`, same, `${label} ${show(raw)} -> ${show(parts)}; ${name}: ${show(other)}`)
    }
    // Chữ đổi HOA / thường không quay lại được (µ của phông TCVN3 viết HOA thành chữ Hy Lạp Μ) thì HOA là chữ khác: bỏ qua.
    const caseRoundTrips = raw.toLocaleUpperCase('vi-VN').toLocaleLowerCase('vi-VN') === raw.toLocaleLowerCase('vi-VN')
    if (caseRoundTrips && (/\p{Lu}/u.test(raw) || /\p{Ll}/u.test(raw))) {
      const up = main.name.splitPersonName(raw.toLocaleUpperCase('vi-VN'))
      const low = main.name.splitPersonName(raw.toLocaleLowerCase('vi-VN'))
      expect('S8 HOA và thường ra như nhau', partsKey(up) === partsKey(low), `${label} ${show(raw)}: HOA ${show(up)} thường ${show(low)}`)
    }
  }
  // S11: bộ đọc độc lập theo luật.
  const oracle = oracleSplit(raw)
  const sameOracle = oracle.first === parts.first && oracle.middle === parts.middle && oracle.last === parts.last && oracle.kind === parts.kind
  expect('S11 khớp bộ đọc độc lập theo luật 3.1', sameOracle, `${label} ${show(raw)}: mã ${show(parts)} luật ${show(oracle)}`)
  // S12: 5 bản chép ra như nhau.
  for (const copy of copies.slice(1)) {
    let other
    try { other = copy.name.splitPersonName(raw) } catch (error) { other = { error: error.message } }
    expect('S12 các bản chép ra như nhau', show(other) === show(parts), `${copy.label} ${show(raw)}: ${show(other)} khác ${show(parts)}`)
  }
  return parts
}

// ---------------------------------------------------------------------------------------------------------------- kiểm điền biến
const SENT = { FIRST_NAME: '\u{F0001}', LAST_NAME: '\u{F0002}', MIDDLE_NAME: '\u{F0003}' }
/** Điền theo câu chữ mục 2: biến rỗng thì bỏ thêm đúng một dấu cách bên cạnh; nhiều biến rỗng liền nhau tính như một. */
function modelFill(text, parts) {
  const value = { [SENT.FIRST_NAME]: parts.first, [SENT.LAST_NAME]: parts.last, [SENT.MIDDLE_NAME]: parts.middle }
  // Gom: [chữ][khoảng trắng + biến rỗng]...
  let out = ''
  let i = 0
  const chars = Array.from(text)
  while (i < chars.length) {
    const ch = chars[i]
    if (value[ch] !== undefined && value[ch] !== '') { out += value[ch]; i++; continue }
    if (ch === ' ' || (value[ch] !== undefined && value[ch] === '')) {
      // Đoạn liền gồm dấu cách và biến rỗng.
      let j = i; let hasEmpty = false
      while (j < chars.length && (chars[j] === ' ' || (value[chars[j]] !== undefined && value[chars[j]] === ''))) { if (chars[j] !== ' ') hasEmpty = true; j++ }
      const run = chars.slice(i, j)
      if (!hasEmpty) out += run.join('')
      else out += run[0] === ' ' && run[run.length - 1] === ' ' ? ' ' : ''
      i = j
      continue
    }
    out += ch
    i++
  }
  return out
}
const PIECES = ['Chào ', 'anh ', 'chị ', '#{FIRST_NAME}', '#{LAST_NAME}', '#{MIDDLE_NAME}', ' ', ', ', '!', '\n', 'ạ', '#{FULL_NAME}', '#{PHONE}',
  '#{INFO1}', '#{SEX{anh-chị-bạn}}', '#{TODAY(DD/MM)}', '(', ')', '"', '#{first_name}', '#{ FIRST_NAME }', '#{FIRSTNAME}', '#{FIRST_NAME', '{Hi|Chào}',
  '#{ORIGINAL_NAME}', '#{INPUT_FULLNAME}', '  ', '\t', 'nhé']
function makeTemplate() {
  const count = 1 + Math.floor(rnd() * 9)
  let out = ''
  for (let i = 0; i < count; i++) out += pick(PIECES)
  return out
}
const NOW = new Date('2026-12-04T03:00:00Z')
const identity = { spin: t => t, phone: (...v) => String(v.find(x => String(x ?? '').trim()) ?? '') }
function modelPick(input, target, source) {
  const name = String(input?.name ?? '').trim()
  const src = source || (String(input?.uid ?? '').trim() ? 'target_first' : 'input_first')
  const list = src === 'input_first' ? [name, target?.originalName, target?.displayName] : [target?.originalName, target?.displayName, name]
  for (const c of list) { const s = String(c ?? '').trim(); if (s && !main.name.isPlaceholderPersonName?.(s) && !/^\+?[\d\s.]+$/.test(s)) return s }
  return ''
}
function checkRender(label, template, input, target, source) {
  const outs = []
  for (const copy of copies) {
    try { outs.push(copy.tpl.renderCampaignTemplateText(template, input, target, NOW, { ...identity, nameSource: source })) } catch (error) { outs.push(`!${error.message}`) }
  }
  const out = outs[0]
  expect('R6 các bản chép điền như nhau', outs.every(o => o === out), `${label} ${show(template)} ${show(input)} ${show(target)}: ${show(outs)}`)
  expect('R1 không còn biến Tên / Họ / Tên đệm', !/#\{(FIRST_NAME|LAST_NAME|MIDDLE_NAME)\}/.test(out), `${label} ${show(template)} -> ${show(out)}`)
  const dataHasNul = JSON.stringify([input, target]).includes('\\u0000')
  if (!dataHasNul) expect('R2 không sinh ký tự NUL', !out.includes('\u0000'), `${label} ${show(template)} -> ${show(out)}`)
  // R3: so mô hình (thay biến tên bằng ký hiệu trước, điền phần còn lại bằng mã thật, rồi điền tên theo mô hình).
  // Data chứa sẵn biến tên ("#{FIRST_NAME}" trong tên khách) thì mã thật điền luôn cùng lượt với biến của nội dung (như #{PHONE} lọt
  // vào từ #{INPUT_FULLNAME}), mô hình hai bước không tả được: bỏ qua R3, R1 / R2 vẫn kiểm.
  const dataHasNameToken = /#\{(FIRST_NAME|LAST_NAME|MIDDLE_NAME)\}/.test(JSON.stringify([input, target]))
  if (!dataHasNul && !dataHasNameToken && !/[\u{F0001}-\u{F0003}]/u.test(JSON.stringify([template, input, target]))) {
    const marked = template.replace(/#\{(FIRST_NAME|LAST_NAME|MIDDLE_NAME)\}/g, (_, k) => SENT[k])
    let base
    try { base = main.tpl.renderCampaignTemplateText(marked, input, target, NOW, { ...identity, nameSource: source }) } catch (error) { base = null }
    if (base !== null && !/#\{(FIRST_NAME|LAST_NAME|MIDDLE_NAME)\}/.test(base)) {
      const parts = main.name.splitPersonName(modelPick(input, target, source))
      const expected = /[\u{F0001}-\u{F0003}]/u.test(base) ? modelFill(base, parts) : base
      expect('R3 điền đúng mô hình (giá trị, dấu cách khi trống)', out === expected, `${label} ${show(template)} ${show(input)} ${show(target)} name=${show(modelPick(input, target, source))} parts=${show(parts)}: ${show(out)} mong ${show(expected)}`)
    }
  }
  // R4: chọn nguồn tên đúng mô hình.
  let picked
  try { picked = main.tpl.pickCampaignPersonName(input, target, source) } catch (error) { picked = `!${error.message}` }
  expect('R4 chọn nguồn tên đúng', picked === modelPick(input, target, source), `${label} ${show(input)} ${show(target)} ${source}: ${show(picked)} mong ${show(modelPick(input, target, source))}`)
  return out
}

// ---------------------------------------------------------------------------------------------------------------- các đường điền khác
const PROBE = '<#{LAST_NAME}>(#{MIDDLE_NAME})[#{FIRST_NAME}]'
const probeOf = parts => `<${parts.last}>(${parts.middle})[${parts.first}]`
function checkPaths(label, name, originalName) {
  const parts = main.name.splitPersonName(name)
  // SMS Desktop / App Server.
  try {
    const out = smsA.renderSmsInputContent({ content: PROBE, schedule: '2026-12-04T03:00:00Z', extraSettings: { smsUseUnicode: true, smsKeepNewLines: true } }, { name }, 0)
    expect('P1 SMS Desktop điền như tách tên', out === probeOf(main.name.splitPersonName(String(name ?? '').trim())).trim(), `${label} ${show(name)}: ${show(out)}`)
  } catch (error) { fail('P1 SMS Desktop điền như tách tên', `${label} ${show(name)}: ${error.message}`) }
  if (web) {
    try {
      const out = web.sms.renderSmsTemplateTokens(PROBE, { name }, NOW)
      expect('P2 SMS Web điền như tách tên', out === probeOf(main.name.splitPersonName(String(name ?? '').trim())), `${label} ${show(name)}: ${show(out)}`)
    } catch (error) { fail('P2 SMS Web điền như tách tên', `${label} ${show(name)}: ${error.message}`) }
  }
  // Bot từ khoá (tên Messenger).
  try {
    const out = keywordBot.renderKeywordReply(PROBE, { displayName: name, now: NOW, random: () => 0 })
    const expected = probeOf(main.name.splitPersonName(modelPick({}, { displayName: name, originalName: name }))).trim()
    expect('P3 bot từ khoá điền như tách tên', out === expected, `${label} ${show(name)}: ${show(out)} mong ${show(expected)}`)
  } catch (error) { fail('P3 bot từ khoá điền như tách tên', `${label} ${show(name)}: ${error.message}`) }
  // Bot sự kiện (tên trong sổ + tên Zalo thật).
  try {
    const out = eventBot.renderEventBotMessage(PROBE, { name, profile: originalName ? { originalName } : null }, NOW, () => 0)
    const display = String(name ?? '').trim() || String(originalName ?? '').trim()
    const expected = probeOf(main.name.splitPersonName(modelPick({}, { displayName: display, originalName: String(originalName ?? '').trim() || display }))).trim()
    expect('P4 bot sự kiện điền như tách tên', out === expected, `${label} ${show(name)} / ${show(originalName)}: ${show(out)} mong ${show(expected)}`)
  } catch (error) { fail('P4 bot sự kiện điền như tách tên', `${label} ${show(name)}: ${error.message}`) }
  if (chatbot) {
    try {
      const target = { displayName: String(name ?? ''), originalName: String(originalName ?? ''), gender: null }
      const out = chatbot.renderChatbotEventText(PROBE, target, NOW.getTime(), () => 0)
      const expected = probeOf(main.name.splitPersonName(modelPick({}, { displayName: target.displayName || undefined, originalName: target.originalName || undefined }))).trim()
      expect('P5 bot Chat (ChatApi) điền như tách tên', out === expected, `${label} ${show(name)}: ${show(out)} mong ${show(expected)}`)
    } catch (error) { fail('P5 bot Chat (ChatApi) điền như tách tên', `${label} ${show(name)}: ${error.message}`) }
  }
  if (web) {
    // Xem trước từng dòng (Zalo theo SĐT): giá trị xem trước phải là giá trị lúc gửi, hoặc "lúc gửi" khi phụ thuộc tên Zalo.
    try {
      const ctx = { channel: 'zalo', mode: 'row', gender: 'unknown', row: { name, phone: '0912345678' }, share: false, optOutEnabled: false,
        smsUseUnicode: true, smsKeepNewLines: true, now: NOW, smsBaseDate: NOW, seed: 1 }
      const { parts: shown } = web.preview.recipientTemplateParts('#{FIRST_NAME}', ctx)
      const token = shown.find(p => p.kind === 'token')
      const runtimeName = modelPick({ name }, null, 'input_first')
      const usesZalo = !runtimeName
      const ok = usesZalo ? token?.state === 'runtime' : (token?.text ?? '') === main.name.splitPersonName(runtimeName).first
      expect('P6 xem trước khớp lúc gửi (Zalo theo SĐT)', ok, `${label} ${show(name)}: ${show(token)} lúc gửi ${usesZalo ? 'tên Zalo' : show(main.name.splitPersonName(runtimeName).first)}`)
    } catch (error) { fail('P6 xem trước khớp lúc gửi (Zalo theo SĐT)', `${label} ${show(name)}: ${error.message}`) }
  }
  return parts
}

// ---------------------------------------------------------------------------------------------------------------- kiểm cú pháp: đã cho lưu thì phải điền hết
function checkSyntax(label, template) {
  for (const [channel, audience] of [['zalo', 'person'], ['zalo', 'group'], ['zalo', 'share'], ['facebook', 'person'], ['sms', 'person'], ['email', 'person']]) {
    let issues
    try { issues = syntaxA.analyzeContentSyntax(template, { channel, audience }).issues } catch (error) { fail('C0 kiểm cú pháp không ném lỗi', `${label} ${show(template)}: ${error.message}`); continue }
    const blocked = issues.some(i => i.severity === 'block')
    const hasName = /#\{(FIRST_NAME|LAST_NAME|MIDDLE_NAME)\}/.test(template)
    if (audience !== 'person' && hasName) expect('C1 group / chia sẻ chặn biến tên', blocked, `${label} ${channel}/${audience} ${show(template)}`)
    if (!blocked && audience === 'person') {
      // Cho lưu thì lúc gửi không còn chữ biến tên nào (viết sai cũng phải bị chặn hoặc nhắc).
      // Facebook điền như campaignScheduler: #{FULL_NAME} và biến tên nhận cả chữ thường / dấu cách.
      const out = channel === 'facebook'
        ? main.tpl.fillCampaignNameTokens(template.replace(/#\{\s*FULL_NAME\s*\}/gi, () => 'Nguyễn Văn An'), main.name.splitPersonName('Nguyễn Văn An'), { loose: true })
        : main.tpl.renderCampaignTemplateText(template, { name: 'Nguyễn Văn An' }, { displayName: 'Nguyễn Văn An', originalName: 'Nguyễn Văn An' }, NOW, identity)
      const leftover = /#\{[^}]*(FIRST|LAST|MIDDLE)[_ ]?NAME[^}]*\}/i.test(out)
      const warned = issues.some(i => /token/.test(i.code))
      expect('C2 cho lưu thì gửi không sót biến tên (hoặc có nhắc)', !leftover || warned, `${label} ${channel} ${show(template)} -> ${show(out)} issues=${show(issues.map(i => `${i.code}:${i.severity}`))}`)
    }
    if (web) {
      let other
      try { other = web.syntax.analyzeContentSyntax(template, { channel, audience }).issues.map(i => `${i.code}:${i.severity}`) } catch (error) { other = [error.message] }
      expect('C3 kiểm cú pháp Web = Desktop', show(other) === show(issues.map(i => `${i.code}:${i.severity}`)), `${label} ${channel}/${audience} ${show(template)}`)
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------- chạy
const started = Date.now()
const truthStats = { total: 0, exact: 0, limit: 0, byForm: {} }
// L1: họ yếu không được trùng họ phổ biến khi bỏ dấu ("Phàn" yếu = "Phan" làm "Phan Huyền" không tách được nữa).
for (const name of O.weak) {
  const clash = O.strong.find(x => stripMarks(x).toLowerCase() === stripMarks(name).toLowerCase())
  expect('L1 họ yếu không trùng họ phổ biến khi bỏ dấu', !clash, `${name} = ${clash}`)
}
for (let i = 0; i < N; i++) {
  const base = makeTruthName()
  const deco = decorate(base.text, base.truth)
  const parts = checkSplit('tạo sinh', deco.text)
  if (!parts) continue
  truthStats.total++
  const stats = truthStats.byForm[base.form] = truthStats.byForm[base.form] || { total: 0, exact: 0 }
  stats.total++
  const ok = fold(parts.first) === fold(deco.truth.first) && fold(parts.middle) === fold(deco.truth.middle) && fold(parts.last) === fold(deco.truth.last)
  // Bỏ dấu làm tên đệm / tên đứng đầu trùng họ phổ biến ("Đình" -> "Dinh" = Đinh): không phân biệt được thứ tự.
  const unmarkedHead = stripMarks(base.text.split(' ')[0]).toLowerCase()
  if (!base.limit && (deco.applied.includes('bỏ dấu') || deco.applied.includes('bỏ dấu chữ đầu')) && base.form.startsWith('west') && O.strong.some(s => stripMarks(s).toLowerCase() === unmarkedHead)) base.limit = 'bỏ dấu, chữ đầu trùng họ phổ biến'
  // Thứ tự Tây cuối là Vũ, bỏ dấu làm tên đứng đầu trùng một họ ("Tú Võ Vũ" -> "Tu Vo Vu" = Từ Võ Vũ): luật đọc theo thứ tự Việt.
  const words3 = base.text.split(' ')
  if (!base.limit && (deco.applied.includes('bỏ dấu') || deco.applied.includes('bỏ dấu chữ đầu')) && base.form.startsWith('west') && words3.length === 3
    && stripMarks(words3[2]).toLowerCase() === 'vu' && O.surnames.some(s => stripMarks(s).toLowerCase() === unmarkedHead)) base.limit = 'bỏ dấu, tên đứng đầu trùng họ, cuối là Vũ'
  // Tên hai chữ, cả hai trùng họ phổ biến khi so không dấu ("Phan Trinh" = Phan Trịnh): luật chủ ý giữ cả tên.
  const plain = w => stripMarks(w).toLowerCase()
  // Tên kèm tỉnh: chỉ đếm phần tên người ("Ly Quan Vung Tau" là tên hai chữ "Ly Quan").
  const truthWords = base.form === 'placeTail' ? `${base.truth.last} ${base.truth.middle} ${base.truth.first}`.split(' ').filter(Boolean) : base.text.split(' ')
  if (!base.limit && truthWords.length === 2 && truthWords.every(w => O.strong.some(x => plain(x) === plain(w))) && !O.strongGiven.some(x => plain(x) === plain(truthWords[1]))) base.limit = 'hai chữ trùng họ phổ biến'
  // Bỏ dấu làm Tên trùng họ phổ biến ("Trinh" = Trịnh, "Vu" = Vũ): không biết họ đứng đầu hay đứng cuối.
  // Bỏ dấu chữ đầu mà các chữ còn lại vốn không dấu ("Vũ Trinh" -> "Vu Trinh") cũng thành tên không dấu.
  const allUnmarked = deco.applied.includes('bỏ dấu') || (deco.applied.includes('bỏ dấu chữ đầu') && [deco.truth.last, deco.truth.middle, deco.truth.first].every(w => stripMarks(w) === w))
  if (!base.limit && allUnmarked && O.strong.some(s => stripMarks(s).toLowerCase() === stripMarks(deco.truth.first).toLowerCase())) base.limit = 'bỏ dấu, Tên trùng họ phổ biến'
  // Bỏ dấu làm tên đệm / tên trùng Văn / Thị ("Vân Anh" -> "Van Anh" = "Văn Anh"; "Đức Vân Đặng" -> "Duc Van Dang").
  const markedGiven = `${base.truth.middle} ${base.truth.first}`.split(' ').filter(Boolean)
  if (!base.limit && deco.applied.includes('bỏ dấu') && markedGiven.some(w => !O.western.includes(w) && O.western.some(x => plain(x) === plain(w)))) base.limit = 'bỏ dấu, tên trùng Văn / Thị'
  // Bỏ dấu riêng chữ đầu: chỉ họ phổ biến (và Hoang / Duong / Ho, trừ Trịnh) còn nhận là họ; họ kép, họ khác thì giữ cả tên.
  if (!base.limit && deco.applied.includes('bỏ dấu chữ đầu') && base.form === 'compound') base.limit = 'bỏ dấu chữ đầu, họ kép'
  // Tên tỉnh viết không dấu chỉ bỏ với các tên không lẫn với tên người (UNMARKED_PLACE_TAILS); tên khác không dấu ("Hai Phong") có thể là tên.
  if (!base.limit && deco.applied.includes('bỏ dấu') && base.form === 'placeTail' && ![...O.unmarkedPlaces].some(x => plain(base.text).endsWith(x))) base.limit = 'bỏ dấu, tên tỉnh viết không dấu'
  // Chữ "Mẹ" chỉ nhận khi viết có dấu ("Me" không dấu giữa tên không gặp ở dữ liệu thật, dễ lẫn "Mê Linh", "Raise Me Up").
  if (!base.limit && deco.applied.includes('bỏ dấu') && base.form === 'momTail') base.limit = 'bỏ dấu, chữ Mẹ viết không dấu'
  // Họ ghi thêm ở cuối viết không dấu: Nguyen / Tran trùng tên hay gặp (Nguyên, Trân), luật giữ là tên.
  if (!base.limit && deco.applied.includes('bỏ dấu') && (base.form === 'tailDup' || base.form === 'tailRepeat') && O.unmarkedAmbiguous.some(x => plain(x) === plain(base.text.split(' ').pop()))) base.limit = 'bỏ dấu, họ cuối trùng tên hay gặp'
  // Thứ tự Tây hai họ viết không dấu: họ giữa trùng tên hay gặp ("Bao Tran Nguyen") thì luật đọc chữ giữa là tên.
  if (!base.limit && deco.applied.includes('bỏ dấu') && base.form === 'west3c' && O.unmarkedMiddleGiven.some(x => plain(x) === plain(base.truth.middle))) base.limit = 'bỏ dấu, họ giữa trùng tên hay gặp'
  // Tên 4 chữ có Tên trùng họ ở đầu, họ không hay làm tên ("Vũ Văn Minh Vũ"): luật coi chữ cuối là họ ghi lại.
  if (!base.limit && base.form === 'vn4' && base.truth.first === base.truth.last && !O.weak.includes(base.truth.last)) base.limit = 'tên 4 chữ, Tên trùng họ ở đầu'
  // Họ lặp ở cuối mà bỏ dấu riêng chữ đầu ("Dang Văn Hùng Đặng"): hai chữ không còn giống nhau, luật không nhận là họ lặp.
  if (!base.limit && deco.applied.includes('bỏ dấu chữ đầu') && base.form === 'tailRepeat' && stripMarks(base.text.split(' ')[0]) !== base.text.split(' ')[0]) base.limit = 'bỏ dấu chữ đầu, họ lặp ở cuối'
  const looseOk = O.strong.concat(O.unmarkedHead).some(x => x !== 'Trịnh' && plain(x) === unmarkedHead)
  if (!base.limit && deco.applied.includes('bỏ dấu chữ đầu') && base.truth.last && base.text.startsWith(`${base.truth.last} `) && !looseOk) base.limit = 'bỏ dấu chữ đầu, họ không phổ biến'
  // Tên hai chữ viết không dấu, họ ở đầu không phổ biến ("Hau Hong" có thể là Hậu Hồng): luật giữ cả tên.
  if (!base.limit && deco.applied.includes('bỏ dấu') && truthWords.length === 2 && base.truth.last && base.text.startsWith(`${base.truth.last} `) && !looseOk) base.limit = 'bỏ dấu, tên hai chữ họ không phổ biến'
  // Tên đứng trước họ viết không dấu: chữ đầu là họ và chữ thứ hai là họ trùng tên đệm hay gặp ("Ha Tran Duc" có thể là Hà Trân Đức),
  // hoặc tên bốn chữ mà chữ đầu không dấu trùng họ ("Quan Nguyen Thi Lan"): luật làm như cũ.
  if (!base.limit && (base.form === 'gsmVT' || base.form === 'gsmGL' || base.form === 'dupGiven') && deco.applied.includes('bỏ dấu')) {
    const w = base.text.split(' ')
    const headSurname = O.surnames.some(x => plain(x) === plain(w[0]))
    if (headSurname && O.unmarkedMiddleGiven.some(x => plain(x) === plain(w[1]))) base.limit = 'bỏ dấu, họ thứ hai trùng tên đệm hay gặp'
    else if (base.form !== 'dupGiven' && w.length === 4 && headSurname && !O.givenLike.some(x => plain(x) === plain(w[0]))) base.limit = 'bỏ dấu, tên đứng đầu trùng họ'
  }
  // Tên đứng trước họ bị bỏ dấu riêng chữ đầu mà thành đúng một họ viết không dấu ("Quân Trần Thị Khánh" -> "Quan Trần Thị Khánh",
  // Quan là họ): giống hệt tên có hai họ ở đầu ("Huỳnh Phan Thị Nhựt Yên"), luật đọc chữ đầu là họ.
  if (!base.limit && (base.form === 'gsmVT' || base.form === 'gsmGL' || base.form === 'dupGiven') && deco.applied.includes('bỏ dấu chữ đầu')) {
    const head = base.text.split(' ')[0]
    if (stripMarks(head) !== head && O.surnames.some(x => x.toLowerCase() === stripMarks(head).toLowerCase()) && !O.givenLike.some(x => plain(x) === plain(head))) base.limit = 'bỏ dấu chữ đầu, tên đứng đầu thành họ'
  }
  // Họ hiếm (không có trong danh sách họ) + Văn/Thị + tên "Việt Nam" ("Danh Văn Việt Nam"): luật chỉ coi "Việt Nam" ở cuối là tên khi
  // chữ đầu là họ trong danh sách, vì "Thị Trường Việt Nam", "Thơ Văn Việt Nam" là tên nhóm; dữ liệu thật chưa gặp tên như vậy.
  if (!base.limit && base.form === 'rareVT' && plain(`${base.truth.middle} ${base.truth.first}`).endsWith('viet nam')) base.limit = 'họ hiếm, tên Việt Nam'
  // Tên hai chữ trước họ + Văn / Thị viết không dấu: chữ đầu trùng họ phổ biến ("Dinh Hung Nguyen Thi") hoặc chữ thứ hai là Văn / Thị
  // không dấu ("Thuy Van Ho Thi": Van = Vân) mà chữ đầu trùng họ thì có thể là tên thường, làm như cũ.
  if (!base.limit && base.form === 'givenFirstVT' && deco.applied.includes('bỏ dấu')) {
    const w = base.text.split(' ')
    if (O.strong.some(x => plain(x) === plain(w[0])) || (O.western.some(x => plain(x) === plain(w[1])) && O.surnames.some(x => plain(x) === plain(w[0])))) base.limit = 'bỏ dấu, tên trước họ trùng họ / Văn'
  }
  // Văn / Thị đứng đầu mà bỏ dấu riêng chữ đó ("Thi Quang Hưng Trần"): "Thi" không dấu giữa tên có dấu là họ Thi, làm như cũ.
  if (!base.limit && base.form === 'west4VT' && deco.applied.includes('bỏ dấu chữ đầu')) base.limit = 'bỏ dấu chữ đầu, Văn / Thị đứng đầu'
  // "Việt Nam" không đi ngay sau họ ở đầu ("Việt Nam Phan Thị", "Nam Ngô Việt Nam"): chữ kinh doanh, giữ cả tên.
  if (!base.limit && (base.form === 'givenFirstVT' || base.form === 'dupGiven') && plain(base.text).includes('viet nam')) base.limit = 'Việt Nam không đi ngay sau họ ở đầu'
  // Tên hai chữ + hai họ viết không dấu: không chắc là thứ tự Tây, làm như cũ.
  if (!base.limit && base.form === 'west4cc' && deco.applied.includes('bỏ dấu')) base.limit = 'bỏ dấu, tên hai chữ + hai họ'
  // Họ ghi thêm ở cuối viết không dấu "Nguyen" / "Tran" có thể là tên Nguyên / Trân ("Le Thanh Nguyen"): làm như cũ.
  if (!base.limit && base.form === 'tailDup3' && deco.applied.includes('bỏ dấu') && O.unmarkedAmbiguous.some(x => plain(x) === plain(base.text.split(' ')[2]))) base.limit = 'bỏ dấu, họ cuối trùng tên hay gặp'
  // Tên lặp mà bỏ dấu riêng chữ đầu ("Khanh Võ Duy Khánh"): hai chữ không còn giống nhau, làm như cũ.
  if (!base.limit && base.form === 'dupGiven' && deco.applied.includes('bỏ dấu chữ đầu')) base.limit = 'bỏ dấu chữ đầu, tên lặp'
  // Bỏ dấu riêng chữ đầu: họ không phổ biến viết không dấu không còn nhận là họ ("Luu Quang Vũ"), làm như thứ tự Tây.
  if (!base.limit && base.form === 'vuGiven' && deco.applied.includes('bỏ dấu chữ đầu') && stripMarks(base.text.split(' ')[0]) !== base.text.split(' ')[0]
    && !O.strong.concat(O.unmarkedHead).includes(base.text.split(' ')[0])) base.limit = 'bỏ dấu chữ đầu, họ không phổ biến trước Vũ'
  // Không dấu, "Van Anh" sau hai họ có thể là Vân Anh ("Nguyen Tran Van Anh"): làm như cũ, lấy hai chữ.
  if (!base.limit && base.form === 'anhAfterVan' && base.text.split(' ').length === 4 && deco.applied.includes('bỏ dấu')) base.limit = 'bỏ dấu, hai họ + Văn / Thị + Anh'
  // Họ hiếm hay làm tên bỏ dấu riêng chữ đầu ("Ha Trần Đức"): không còn là họ, giữ cả tên như tên đứng trước họ thường.
  if (!base.limit && base.form === 'gsmGL' && deco.applied.includes('bỏ dấu chữ đầu') && stripMarks(base.text.split(' ')[0]) !== base.text.split(' ')[0]) base.limit = 'bỏ dấu chữ đầu, họ hiếm hay làm tên'
  if (ok) { truthStats.exact++; stats.exact++; pass('T1 đúng đáp án (tên tạo sinh)') } else if (base.limit) { truthStats.limit++; note(`giới hạn đã ghi: ${base.limit}`) } else {
    fail('T1 đúng đáp án (tên tạo sinh)', `${base.form} [${deco.applied.join(', ')}] ${show(deco.text)}: ${show(parts)} mong ${show(deco.truth)}`)
  }
  // Điền biến với tên tạo sinh và dữ liệu sai cố ý.
  const junk = chance(0.2) ? makeJunk() : null
  const input = { name: chance(0.7) ? (junk ?? deco.text) : '', uid: chance(0.3) ? String(1000000000 + Math.floor(rnd() * 1e9)) : '', phone: '0912345678', info1: chance(0.2) ? pick(JUNK_PIECES) : 'x' }
  const target = chance(0.8) ? { displayName: chance(0.5) ? deco.text : String(Math.floor(rnd() * 1e15)), originalName: chance(0.6) ? makeTruthName().text : '', phone: '0912345678', gender: pick([0, 1, null]) } : null
  const source = pick([undefined, 'input_first', 'target_first'])
  checkRender('điền', makeTemplate(), input, target, source)
  if (i % 4 === 0) checkPaths('đường', chance(0.85) ? deco.text : makeJunk(), chance(0.5) ? makeTruthName().text : '')
  if (i % 8 === 0) checkSyntax('cú pháp', makeTemplate())
}
// Dữ liệu sai cố ý.
for (let i = 0; i < Math.ceil(N / 4); i++) {
  const junk = makeJunk()
  checkSplit('sai cố ý', junk, { noVariants: typeof junk !== 'string' })
  try { main.tpl.hasCampaignNameTokens(junk); pass('R5 hasCampaignNameTokens không ném lỗi') } catch (error) { fail('R5 hasCampaignNameTokens không ném lỗi', `${show(String(junk))}: ${error.message}`) }
}
// Hàm điền nhận thẳng chuỗi dài / nhiều biến rỗng.
for (const size of [1000, 20000, 100000]) {
  const text = '#{MIDDLE_NAME} '.repeat(size / 15) + ' '.repeat(size)
  const t0 = Date.now()
  main.tpl.fillCampaignNameTokens(text, { first: '', middle: '', last: '', kind: 'empty' })
  expect('S10 điền biến chuỗi dài', Date.now() - t0 < 200, `${size} ký tự mất ${Date.now() - t0}ms`)
}
// Tên thật (mẫu ngoài repo).
let realCount = 0
if (REAL) {
  const pool = JSON.parse(fs.readFileSync(REAL, 'utf8'))
  const realKinds = {}
  for (let i = 0; i < Math.min(REAL_N, pool.length); i++) {
    const [source, name] = pool[Math.floor(rnd() * pool.length)]
    const parts = checkSplit(`thật:${source}`, name)
    realCount++
    if (parts) realKinds[parts.kind] = (realKinds[parts.kind] || 0) + 1
    if (i % 3 === 0) checkPaths(`thật:${source}`, name, pool[Math.floor(rnd() * pool.length)][1])
    // Tên giữ chỗ (cả ô là SĐT, email, link, "Khách hàng 05872") không được thành Tên. Chữ "@..." của tên bị cắt không phải email.
    if (parts && /^[+\d\s.\-()]+$|^\s*[^\s@]+@[^\s@.]+\.[^\s@]+\s*$|^\s*\S*:\/\/\S*\s*$|^\s*kh[aá]ch\s*h[aà]ng\s*\d+\s*$|ng[ưu][ờo]i d[ùu]ng (facebook|zalo)/i.test(String(name))) {
      expect('S13 tên giữ chỗ (SĐT, email, link, khách hàng N) ra Tên trống', parts.first === '', `thật:${source} ${show(name)} -> ${show(parts)}`)
    }
    // Danh xưng không phải tên ("Chị Lan", "Em Ngọc", "A Hùng") không nằm trong Tên.
    if (parts && /^\s*(chị|em|[ace])\.?\s+\p{L}{2,}/iu.test(String(name)) && !/^\s*(chi)\s/i.test(String(name))) {
      expect('S14 danh xưng đầu không nằm trong Tên', !/^(chị|em|[ace]\.?)(\s|$)/iu.test(parts.first), `thật:${source} ${show(name)} -> ${show(parts)}`)
    }
  }
  note(`tên thật theo loại: ${show(realKinds)}`, 0)
}

// ---------------------------------------------------------------------------------------------------------------- báo cáo
const failing = [...results.entries()].filter(([, r]) => r.fail > 0)
const totalChecks = [...results.values()].reduce((s, r) => s + r.fail + r.pass, 0)
console.log(`vòng seed=${SEED}: ${N} tên tạo sinh, ${Math.ceil(N / 4)} dữ liệu sai cố ý, ${realCount} tên thật, ${copies.length} bản chép; ${totalChecks} lần kiểm, ${((Date.now() - started) / 1000).toFixed(1)}s`)
console.log(`đáp án tên tạo sinh: ${truthStats.exact}/${truthStats.total} đúng, ${truthStats.limit} thuộc giới hạn đã ghi; theo dạng ${show(Object.fromEntries(Object.entries(truthStats.byForm).map(([k, v]) => [k, `${v.exact}/${v.total}`])))}`)
for (const [key, value] of notes) console.log(value ? `${key}: ${value}` : key)
for (const [check, r] of [...results.entries()].sort()) console.log(`${r.fail ? 'HỎNG' : 'ĐẠT '} ${check}: ${r.pass} đạt, ${r.fail} hỏng`)
for (const [check, r] of failing) {
  console.log(`\n== ${check} (${r.fail})`)
  for (const example of r.examples.slice(0, 6)) console.log(`  ${example}`)
}
if (DUMP) fs.writeFileSync(DUMP, JSON.stringify(Object.fromEntries(failing.map(([k, r]) => [k, r.examples])), null, 1))
console.log(failing.length ? `\n${failing.length} nhóm kiểm hỏng` : '\nSẠCH: không nhóm kiểm nào hỏng')
process.exit(failing.length ? 1 : 0)
