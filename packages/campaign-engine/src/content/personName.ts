/**
 * Tách tên người Việt thành Tên / Họ / Tên đệm cho biến #{FIRST_NAME} / #{LAST_NAME} / #{MIDDLE_NAME}.
 * Bản gốc ở akaAgent src/shared/personName.ts; engine, WebApp campaign-core và ChatApi chép nguyên văn (chỉ thêm .js cho import
 * tương đối). Sửa luật ở đây trước rồi chép lại; bộ ca kiểm ở scripts/name-personalization/cases.json.
 * Không tách được thì Tên = cả tên đã làm sạch, Họ / Tên đệm trống (giống #{FULL_NAME} hôm nay). Quy tắc và số đo:
 * docs/NAME_PERSONALIZATION_PLAN.md mục 3.
 */
export type PersonNameKind =
  | 'empty'
  | 'single'
  | 'surname_first'
  | 'surname_last'
  | 'no_surname'
  | 'kept_whole'

export interface PersonNameParts {
  first: string
  middle: string
  last: string
  kind: PersonNameKind
}

const SURNAMES = `Nguyễn Trần Lê Phạm Hoàng Huỳnh Phan Vũ Võ Đặng Bùi Đỗ Hồ Ngô Dương Lý Đào Đoàn Vương Trịnh Trương Đinh Lâm Mai Hà Lưu Tạ Tô Thái
Kiều Cao Châu Quách Lương Tăng Hứa Từ Thân Văn Đàm La Mạc Kim Lại Triệu Chu Phùng Diệp Lục Giang Tống Âu Ông Viên Khúc Mã Nghiêm Ninh Thạch Doãn Bạch
Đồng Lạc Lò Hầu Quan Lã Vi Tôn Ứng Phí Trang Tiêu Hàn Nông Lỗ Khổng Bế Hoa Sơn Đường Ma Cù Cung Bạc Biện Cổ Diêm Đới Giáp Hùng Khương Kha Lều Mẫn
Mạch Mông Nhan Phó Phương Quang Thiều Thi Trình Quản Hồng Vưu Yên Đậu Ngụy Lăng`.split(/\s+/)
const COMPOUND_SURNAMES = ['Công Tằng Tôn Nữ', 'Tôn Thất', 'Tôn Nữ', 'Âu Dương']
/** Họ phổ biến, hầu như không làm tên riêng: được nhận cả khi đứng cuối ("Lan Nguyễn"). */
const STRONG_SURNAMES = 'Nguyễn Trần Lê Phạm Huỳnh Phan Vũ Võ Đặng Bùi Đỗ Ngô Trương Đinh Đoàn Trịnh'.split(' ')
/** Họ hay làm tên riêng / tên đệm: chỉ nhận là họ khi tên có từ 3 từ ("Mai Anh" là tên, "Mai Thị Hoa" có họ Mai). */
const WEAK_SURNAMES = ('Mai Hoàng Lâm Kim Hà Châu Thái Quang Phương Hoa Sơn Trang Giang Văn Thi Tô Tiêu La Cao Lương Từ Hàn Kiều Đào Dương Ông Ma '
  + 'Yên Hùng Lạc Thân Ninh Đồng Lục Viên Bạch Mạc Quan Lã').split(' ')
/** Tên đệm hay gặp của thứ tự Tây ("An Văn Nguyễn"). */
const WESTERN_MIDDLE = ['Văn', 'Thị']
/** Âm tiết cuối của tên ghép hai chữ: giữ cả hai chữ ("Tuấn Anh", "Lan Anh"). */
const TWO_WORD_GIVEN_LAST = ['Anh']
const HONORIFICS = new Set(['ông', 'bà', 'cô', 'chú', 'bác', 'mr', 'mr.', 'ms', 'ms.', 'mrs', 'mrs.', 'dr', 'dr.', 'a.', 'c.', 'e.', 'kh', 'kh.',
  'sếp', 'thầy'])
const TRAILING_TAGS = new Set(['hn', 'hcm', 'sg', 'dn', 'hp', 'ct', 'agent', 'sale', 'sales', 'ceo', 'manager', 'admin', 'official', 'tv', 'vip'])
const BUSINESS_WORDS = new RegExp('(?:^|\\s)(shop|spa|store|bđs|bds|cty|tnhh|salon|studio|official|group|mart|homestay|nail|nails|mobile|auto|land|'
  + 'house|hotel|cafe|coffee|quán|tiệm|xưởng|đại lý|nội thất|thời trang|mỹ phẩm|cskh|hỗ trợ|nhà đất|bất động sản|công ty|nha khoa|phòng khám|'
  + 'thẩm mỹ|việt nam|vn|kids|baby|fashion|beauty|clinic|travel|food|order|sỉ|kho|realty|agency|media|marketing|bảo hiểm|kế toán|truyền thông|'
  + 'miền tây|realtor|corp|ngân hàng|bank|tour|xe|oto|ô tô|vnpt|viettel|mobifone|fpt|hr|admin|team)(?=\\s|$)', 'iu')
/** Âm tiết tiếng Việt viết không dấu: phụ âm đầu + vần + phụ âm cuối. */
// Viết bằng RegExp(...): tsconfig.web.json không đặt target nên không nhận cờ u trong biểu thức viết thẳng.
const NOT_NAME_CHAR = new RegExp("[^\\p{L}\\p{M}\\p{N}\\s'.?]", 'gu')
const NOT_LATIN_CHAR = new RegExp("[^\\p{Script=Latin}\\s'.]", 'u')
const SYLLABLE = /^(ngh|ng|nh|ch|gh|gi|kh|ph|qu|th|tr|b|c|d|g|h|k|l|m|n|p|r|s|t|v|x)?(uye|uya|uyu|ieu|yeu|uoi|uou|oai|oay|oao|oeo|uay|ia|ie|ye|ua|uo|ue|uy|ai|ao|au|ay|eo|eu|iu|oa|oe|oi|ui|ou|uu|a|e|i|o|u|y)(ch|ng|nh|c|m|n|p|t)?$/

const stripMarks = (text: string): string => text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
const lower = (text: string): string => text.toLocaleLowerCase('vi-VN')
const capitalize = (word: string): string => word ? word.charAt(0).toLocaleUpperCase('vi-VN') + lower(word.slice(1)) : word
const isSyllable = (word: string): boolean => SYLLABLE.test(stripMarks(word).toLowerCase())

/** Làm sạch tên: bỏ phần trong ngoặc, cắt ở dấu phân cách, chỉ giữ chữ / số / dấu cách / ' . ?. */
export function cleanPersonName(raw: unknown): string {
  let text = String(raw ?? '').normalize('NFC')
  text = text.replace(/\(.*?\)|\[.*?\]|\{.*?\}/g, ' ')
  text = text.split(/\s[-|–—_/]\s|\s?\|\s?/)[0] || ''
  return text.replace(NOT_NAME_CHAR, ' ').replace(/\s+/g, ' ').trim()
}

export function splitPersonName(raw: unknown): PersonNameParts {
  let text = cleanPersonName(raw)
  if (!text) return { first: '', middle: '', last: '', kind: 'empty' }
  const keepWhole = (): PersonNameParts => ({ first: text, middle: '', last: '', kind: 'kept_whole' })
  if (/\d/.test(text) || /\?/.test(text)) return keepWhole()
  if (NOT_LATIN_CHAR.test(text.normalize('NFD').replace(/[̀-ͯ]/g, ''))) return keepWhole()
  if (BUSINESS_WORDS.test(text)) return keepWhole()

  let words = text.split(' ').filter(Boolean)
  const at = (index: number): string => words[index] ?? ''
  while (words.length > 1 && TRAILING_TAGS.has(stripMarks(at(words.length - 1)).toLowerCase())) words.pop()
  if (words.every(word => word === word.toLocaleUpperCase('vi-VN')) || words.every(word => word === lower(word))) words = words.map(capitalize)
  while (words.length > 1 && HONORIFICS.has(lower(at(0))) && at(1).replace(/\./g, '').length > 1) words.shift()
  text = words.join(' ')
  if (words.length === 1) return { first: at(0), middle: '', last: '', kind: 'single' }
  if (words.length > 5) return keepWhole()
  if (words.some(word => word.replace(/\./g, '').length === 1 && !/^[YÝyý]$/.test(word))) return keepWhole()

  // Tên có dấu thì so họ có dấu ("Hương Nguyên" không phải họ Nguyễn); tên không dấu thì so không dấu.
  const withMarks = stripMarks(text) !== text
  const same = (word: string, name: string): boolean => withMarks
    ? lower(word) === lower(name)
    : stripMarks(word).toLowerCase() === stripMarks(name).toLowerCase()
  const inList = (word: string, list: readonly string[]): boolean => list.some(name => same(word, name))
  const surnameFirst = (lastCount: number): PersonNameParts => {
    const given = words.slice(lastCount)
    // Tên ghép hai chữ kết thúc bằng "Anh" ("Nguyễn Tuấn Anh" -> Tuấn Anh), trừ khi chữ trước là Văn / Thị ("Nguyễn Văn Anh" -> Anh).
    const twoWord = given.length >= 2 && inList(given[given.length - 1] ?? '', TWO_WORD_GIVEN_LAST)
      && !inList(given[given.length - 2] ?? '', WESTERN_MIDDLE)
    const firstCount = twoWord ? 2 : 1
    return {
      last: words.slice(0, lastCount).join(' '),
      middle: given.slice(0, given.length - firstCount).join(' '),
      first: given.slice(given.length - firstCount).join(' '),
      kind: 'surname_first'
    }
  }

  for (const compound of COMPOUND_SURNAMES) {
    const parts = compound.split(' ')
    if (words.length > parts.length && parts.every((part, index) => same(at(index), part))) return surnameFirst(parts.length)
  }

  const head = at(0)
  const tail = at(words.length - 1)
  const second = at(1)
  // Họ phổ biến đứng cuối, chữ đầu không phải họ phổ biến: "Lan Trần", "Ngọc Ánh Phạm", "An Văn Nguyễn".
  if (words.length <= 3 && inList(tail, STRONG_SURNAMES) && !inList(head, STRONG_SURNAMES)) {
    if (words.length === 2) return { first: head, middle: '', last: tail, kind: 'surname_last' }
    if (inList(second, WESTERN_MIDDLE)) return { first: head, middle: second, last: tail, kind: 'surname_last' }
    if (inList(second, TWO_WORD_GIVEN_LAST)) return { first: `${head} ${second}`, middle: '', last: tail, kind: 'surname_last' }
    return { first: second, middle: head, last: tail, kind: 'surname_last' }
  }

  const headIsSurname = inList(head, SURNAMES) && (!inList(head, WEAK_SURNAMES) || words.length >= 3)
  if (headIsSurname) return words.every(isSyllable) ? surnameFirst(1) : keepWhole()
  return { first: text, middle: '', last: '', kind: 'no_surname' }
}
