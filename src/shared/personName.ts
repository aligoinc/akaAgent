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
Mạch Mông Nhan Phó Phương Quang Thiều Thi Trình Quản Hồng Vưu Yên Đậu Ngụy Lăng
Khuất Sầm Ung Giàng Tráng Hán Lường Cấn Tào Sùng Quàng Vì Ng Tr`.split(/\s+/)
const COMPOUND_SURNAMES = ['Công Tằng Tôn Nữ', 'Tôn Thất', 'Tôn Nữ', 'Âu Dương']
/** Họ phổ biến, hầu như không làm tên riêng: được nhận cả khi đứng cuối ("Lan Nguyễn"). "Ng", "Tr": họ viết tắt ("Ng Thị Kim Hằng"). */
const STRONG_SURNAMES = 'Nguyễn Trần Lê Phạm Huỳnh Phan Vũ Võ Đặng Bùi Đỗ Ngô Trương Đinh Đoàn Trịnh Ng Tr'.split(' ')
/** Họ phổ biến cũng hay làm tên riêng ("Trần Vũ"): hai họ phổ biến liền nhau mà chữ sau ở đây thì vẫn tách. */
const STRONG_ALSO_GIVEN = ['Vũ']
/** Họ phổ biến không làm tên: đứng cuối tên từ 4 chữ có họ ở đầu là họ ghi thêm ("Vũ Việt Cường Ngô" -> Cường). */
const NOT_GIVEN_SURNAMES = ['Nguyễn', 'Trần', 'Phạm', 'Bùi', 'Đỗ', 'Ngô']
/** Họ phổ biến viết không dấu trùng một tên / tên đệm hay gặp (Nguyên, Trân, Lệ, Trường, Đình, Đoan, Đăng, Trinh). */
const UNMARKED_AMBIGUOUS_SURNAMES = ['Nguyễn', 'Trần', 'Lê', 'Trương', 'Đinh', 'Đoàn', 'Đặng', 'Trịnh']
/**
 * Họ viết không dấu đứng giữa "tên + họ + họ" thường là tên (Trân, Trường, Trinh, Đoan, Đăng): "Bao Tran Nguyen" = Nguyễn Bảo Trân.
 * "Nguyen" / "Le" ở chỗ đó thường là họ ("Minh Nguyen Dinh", "Harry Nguyen Le" -> Minh, Harry), nên không có trong danh sách này.
 */
const UNMARKED_MIDDLE_GIVEN_SURNAMES = ['Trần', 'Trương', 'Đinh', 'Đoàn', 'Đặng', 'Trịnh']
/**
 * Họ hiếm hay làm tên riêng: đứng đầu tên ba chữ mà chữ thứ hai là họ phổ biến thì là tên đứng trước họ, không phải họ
 * ("Hùng Trần Đức" = Trần Đức Hùng, "Trang Đỗ Hoài" = Đỗ Hoài Trang).
 */
const GIVEN_LIKE_SURNAMES = ['Hùng', 'Sơn', 'Trang', 'Phương', 'Hoa', 'Hồng', 'Giang', 'Quang', 'Hà']
/** Họ hay là chữ đầu của tên nữ viết trước họ ("Kim Chi Vũ", "Mai Hương Vũ"). */
const FEMALE_GIVEN_SURNAMES = ['Kim', 'Mai']
/** Họ viết tắt (đã có trong danh sách họ): không có nguyên âm nhưng vẫn nhận là họ khi đứng đầu ("Ng Thị Kim Hằng"). */
const SURNAME_ABBREVIATIONS = ['Ng', 'Tr']
/** Ngoài họ phổ biến, các họ này viết không dấu ở đầu tên có dấu vẫn nhận là họ ("Hoang Văn Nam"). */
const UNMARKED_HEAD_SURNAMES = ['Hoàng', 'Dương', 'Hồ']
/** Họ hay làm tên riêng / tên đệm: chỉ nhận là họ khi tên có từ 3 từ ("Mai Anh" là tên, "Mai Thị Hoa" có họ Mai). */
const WEAK_SURNAMES = ('Mai Hoàng Lâm Kim Hà Châu Thái Quang Phương Hoa Sơn Trang Giang Văn Thi Tô Tiêu La Cao Lương Từ Hàn Kiều Đào Dương Ông Ma '
  + 'Yên Hùng Lạc Thân Ninh Đồng Lục Viên Bạch Mạc Quan Lã Hồng Nhan Vi Diệp Giáp Khương Mẫn Thạch Cung Kha '
  + 'Khuất Sầm Ung Giàng Tráng Hán Lường Cấn Tào Sùng Quàng Vì').split(' ')
/** Tên đệm hay gặp của thứ tự Tây ("An Văn Nguyễn"). */
const WESTERN_MIDDLE = ['Văn', 'Thị']
/** Âm tiết cuối của tên ghép hai chữ: giữ cả hai chữ ("Tuấn Anh", "Lan Anh"). */
const TWO_WORD_GIVEN_LAST = ['Anh']
/** Danh xưng đứng đầu (so chữ thường, bỏ dấu chấm: "A." = "A"). Không bỏ "Anh" vì "Anh" cũng là tên ("Anh Đào"). */
const HONORIFICS = new Set(['ông', 'bà', 'cô', 'chú', 'bác', 'chị', 'em', 'mr', 'ms', 'mrs', 'miss', 'madam', 'dr', 'a', 'c', 'e', 'kh', 'sếp', 'thầy'])
/** Danh xưng không bao giờ là chữ của tên người: đứng giữa tên là ghi chú ("Vũ Chị Trang Béo", "Cổ Loa Chị Kiên"), không tách. */
const MID_HONORIFICS = new Set(['chị', 'chú', 'bác', 'cô'])
/** Chức danh nghề ở đầu hoặc cuối tên, bỏ đi (so chữ bỏ dấu, chữ thường, bỏ dấu chấm): "Bác Sĩ Thanh", "Thầy Giáo Bùi Việt", "Lan Giáo Viên". */
const JOB_TITLES = new Set(['bac si', 'bac sy', 'bs', 'duoc si', 'ds', 'nha si', 'y ta', 'dieu duong', 'luat su', 'ls', 'kien truc su', 'kts', 'ky su', 'ks',
  'giao vien', 'gv', 'giang vien', 'co giao', 'thay giao', 'ths', 'ts', 'pgs', 'gs', 'luong y', 'hoa si', 'hoa sy',
  'ca si', 'nghe si', 'nhac si', 'thac si', 'tien si', 'hoa hau', 'tro ly', 'tro li',
  'nha sy', 'duoc sy', 'ca sy', 'nghe sy', 'nhac sy', 'thac sy', 'tien sy'])
/** Chức danh chỉ bỏ khi đứng đầu tên: ở cuối tên là tên người ("Đinh Tiến Sỹ" là anh Tiến Sỹ, "Tiến Sĩ Xiêm" là tiến sĩ Xiêm). */
const HEAD_ONLY_TITLES = new Set(['tien si', 'tien sy'])
/** Viết có dấu trùng chức danh khi bỏ dấu nhưng là tên / từ khác ("Bùi Diệu Dương" không phải điều dưỡng, "Ký Sự", "Hòa Hậu"). */
const NOT_JOB_TITLES = new Set(['diệu dương', 'ký sự', 'hòa hậu', 'hoà hậu', 'đs'])
const isJobTitle = (part: string): boolean => JOB_TITLES.has(stripMarks(part).toLowerCase().replace(/\./g, ''))
  && !NOT_JOB_TITLES.has(part.toLocaleLowerCase('vi-VN').replace(/\./g, ''))
const TRAILING_TAGS = new Set(['hn', 'hcm', 'sg', 'dn', 'hp', 'ct', 'agent', 'sale', 'sales', 'ceo', 'manager', 'admin', 'official', 'tv', 'vip'])
/** Đuôi gắn thêm chỉ nhận khi viết không dấu ("Lâm It" là dân IT, "Lu Ít" là tên). */
const UNMARKED_TRAILING_TAGS = new Set(['it'])
/**
 * Tên tỉnh / thành phố đứng cuối tên, bỏ đi ("Phan Cường Quảng Ninh" -> Cường, "Hùng Đà Nẵng" -> Hùng). Chỉ tên không làm tên người:
 * "Thái Bình", "Hà Giang", "Thanh Hóa", "Hải Dương", "Long An", "Huế" là tên người nên không bỏ. So chữ thường có dấu; tên ở
 * UNMARKED_PLACE_TAILS nhận cả không dấu (không lẫn với tên người khi bỏ dấu).
 */
const PLACE_TAILS = new Set(['hà nội', 'sài gòn', 'đà nẵng', 'hải phòng', 'cần thơ', 'vũng tàu', 'bà rịa', 'hồ chí minh', 'nha trang', 'đà lạt',
  'quảng ninh', 'bắc ninh', 'hưng yên', 'quảng ngãi', 'quảng nam', 'quảng bình', 'quảng trị', 'bắc giang', 'lạng sơn', 'cao bằng', 'lào cai',
  'yên bái', 'gia lai', 'kon tum', 'đắk lắk', 'đắk nông', 'tây ninh', 'đồng tháp', 'sóc trăng', 'bạc liêu', 'cà mau', 'bến tre', 'trà vinh',
  'đồng nai', 'hà tĩnh', 'tiền giang', 'hậu giang', 'nghệ an', 'ninh thuận', 'biên hòa', 'biên hoà', 'thủ đức', 'gò vấp', 'hạ long', 'điện biên',
  'lai châu', 'bắc kạn', 'sơn la', 'lâm đồng', 'quy nhơn', 'buôn ma thuột', 'tây nguyên', 'dĩ an', 'cần giờ', 'ninh hiệp', 'phú mỹ hưng'])
const UNMARKED_PLACE_TAILS = new Set(['ha noi', 'sai gon', 'da nang', 'vung tau', 'ba ria'])
/** Danh từ chung đứng trước tên tỉnh, không phải tên người ("Người Bắc Ninh", "Hội Sales Bắc Ninh", "Việc Hà Nội"). */
const NOT_GIVEN_SINGLE = new Set(['người', 'dân', 'việc', 'hội', 'nhóm', 'trai', 'gái', 'tranh', 'tre', 'go'])
const BUSINESS_WORDS = new RegExp('(?:^|\\s)(shop|spa|store|bđs|bds|cty|tnhh|salon|studio|official|group|mart|homestay|nail|nails|mobile|auto|land|'
  + 'house|hotel|cafe|coffee|quán|tiệm|xưởng|đại lý|nội thất|thời trang|mỹ phẩm|cskh|hỗ trợ|nhà đất|bất động sản|công ty|nha khoa|phòng khám|'
  + 'thẩm mỹ|việt nam|vn|kids|baby|fashion|beauty|clinic|travel|food|order|sỉ|kho|realty|agency|media|marketing|bảo hiểm|kế toán|truyền thông|'
  + 'miền tây|realtor|corp|ngân hàng|bank|tour|xe|oto|ô tô|vnpt|viettel|mobifone|fpt|hr|admin|team|khách|đầu tư|'
  + 'hải sản|xây dựng|việc làm|mua bán|cho thuê|chung cư|tuyển dụng|cộng đồng|máy|'
  + 'tạp hóa|tạp hoá|vi tính|nhôm kính|đồ chơi|lắp mạng|điện lạnh|điện máy|điện thoại|điện nước|nhà hàng|khách sạn|dịch vụ|vật liệu|'
  + 'thiết kế|in ấn|quảng cáo|sửa chữa|cửa hàng|siêu thị|chợ|văn phòng|văn hóa|văn hoá|thi công|thạch cao|du lịch|dự án|trang trí|trang sức|nhà phố|quầy|di sản|đồng phục|nông sản|nhôm|bánh|nhà đẹp|sắt|'
  + 'hoa tươi|du học|xklđ|xkld|sữa|gỗ|nhập khẩu|cứu hộ|phụ kiện|bách hóa|bách hoá|'
  + 'gia dụng|tín dụng|phòng vé|chuyển nhượng|rèm|cấp nước|cung cấp|lọc nước|vận tải|gạch|đào tạo|tiếng anh|tiếng trung|chủ mới|sửa nhà|'
  + 'quần áo|rượu|hoa quả|cà phê|áo dài|gạo|số đẹp|sàn|cơm|vải|nhựa|trả góp|lao động|cung ứng|'
  + '(?<!(?:văn|thị)\\s)(?:dạy|đất)|địa ốc|căn hộ|thương mại|nhà thuốc|gym|chụp ảnh|nối mi|âm nhạc|npp|dvdl|quê hương|hộ chiếu|visa)(?=\\s|$)', 'iu')
/** Tên giữ chỗ không phải tên người (so trên chữ đã bỏ dấu, chữ thường): "Khách hàng 05872", "Người dùng Facebook", "Tài khoản bị khóa" (Zalo). */
const PLACEHOLDER_NAME = /^(khach hang|khach|kh|nguoi dung|nguoi dung facebook|nguoi dung zalo|facebook user|zalo user|user|unknown|no name|noname|khong ten|chua co ten|tai khoan ngung hoat dong|tai khoan bi khoa|tai khoan da bi xoa)( \d+)?$/
// Viết bằng RegExp(...): tsconfig.web.json không đặt target nên không nhận cờ u trong biểu thức viết thẳng.
/** Ký tự ẩn: xoá hẳn (không thay bằng dấu cách) để chữ bị chèn ký tự ẩn vẫn liền ("N" + ký tự ẩn + "guyễn" -> "Nguyễn"). */
const INVISIBLE_CHAR = new RegExp('[\\p{Cf}\\p{Variation_Selector}\\u034f\\u115f\\u1160\\u17b4\\u17b5\\u3164\\uffa0\\u20d0-\\u20ff]', 'gu')
const CURLY_APOSTROPHE = /[‘’ʼ´`]/g
/** Link và email trong ô tên: bỏ cả cụm. */
const LINK_OR_EMAIL = /\S*:\/\/\S*|(?:^|\s)www\.\S+|\S+@\S+\.\S+/gi
const NOT_NAME_CHAR = new RegExp("[^\\p{L}\\p{M}\\p{N}\\s'.?]", 'gu')
/** Dấu thanh / dấu phụ không đứng sau chữ (còn lại sau khi bỏ emoji, ví dụ dấu biến thể của "tim" ❤). */
const ORPHAN_MARK = new RegExp('(^|[^\\p{L}\\p{M}])\\p{M}+', 'gu')
const HAS_LETTER = new RegExp('\\p{L}', 'u')
const HAS_LETTER_OR_DIGIT = new RegExp('[\\p{L}\\p{N}]', 'u')
const NOT_LATIN_CHAR = new RegExp("[^\\p{Script=Latin}\\s'.]", 'u')
/** Có nguyên âm (chữ viết tắt kiểu "Hg", "Jpk", "Tn" thì không). */
const VOWEL = /[aeiouy]/i
const SYLLABLE = /^(ngh|ng|nh|ch|gh|gi|kh|ph|qu|th|tr|dz|b|c|d|g|h|k|l|m|n|p|r|s|t|v|x)?(uye|uya|uyu|ieu|yeu|uoi|uou|oai|oay|oao|oeo|uay|ia|ie|ye|ua|uo|ue|uy|ai|ao|au|ay|eo|eu|iu|oa|oe|oi|ui|ou|uu|a|e|i|o|u|y)(ch|ng|nh|c|m|n|p|t)?$/

const stripMarks = (text: string): string => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
const lower = (text: string): string => text.toLocaleLowerCase('vi-VN')
const capitalize = (word: string): string => word ? word.charAt(0).toLocaleUpperCase('vi-VN') + lower(word.slice(1)) : word
const isSyllable = (word: string): boolean => SYLLABLE.test(stripMarks(word).toLowerCase())
const hasVowel = (word: string): boolean => VOWEL.test(stripMarks(word))

/** Bỏ phần trong ngoặc (cả ngoặc lồng nhau, không quay lui nên chuỗi dài vẫn nhanh). */
function removeBracketed(text: string): string {
  let out = text
  for (let round = 0; round < 4; round += 1) {
    const next = out.replace(/\([^()]*\)|\[[^[\]]*\]|\{[^{}]*\}/g, ' ')
    if (next === out) break
    out = next
  }
  return out
}

/**
 * Làm sạch tên: bỏ ký tự ẩn, link / email, phần trong ngoặc; cắt ở dấu phân cách (` - | – — _ /`, `|`, `,`, `;`), lấy đoạn đầu có chữ;
 * chỉ giữ chữ / số / dấu cách / ' . ?; bỏ dấu phụ đứng lẻ, dấu ' . ở hai đầu từ và từ không có chữ / số.
 */
export function cleanPersonName(raw: unknown): string {
  let text = (typeof raw === 'string' ? raw : raw == null ? '' : String(raw)).normalize('NFC')
  // Chữ Ð / ð (eth, gõ thay Đ / đ ở một số bộ gõ / bảng mã cũ: "Nguyễn Văn Ðạt") đổi về Đ / đ.
  text = text.replace(/Ð/g, 'Đ').replace(/ð/g, 'đ')
  text = text.replace(INVISIBLE_CHAR, '').replace(CURLY_APOSTROPHE, "'").replace(LINK_OR_EMAIL, ' ')
  text = removeBracketed(text)
  const pieces = text.split(/\s[-|–—_/]\s|\s?\|\s?|[,;]/)
  const hasLetter = (piece: string): boolean => HAS_LETTER.test(piece.replace(NOT_NAME_CHAR, ' '))
  // Đoạn chỉ có danh xưng / chức danh nghề ("A - Thanh Hằng", "C | Lan", "BS - Hoa") không phải tên: lấy đoạn có chữ kế tiếp.
  const onlyTitles = (piece: string): boolean => {
    const items = piece.replace(NOT_NAME_CHAR, ' ').split(/\s+/).filter(Boolean).map(item => lower(item).replace(/\./g, ''))
    for (let index = 0; index < items.length;) {
      const size = [3, 2, 1].find(length => index + length <= items.length && isJobTitle(items.slice(index, index + length).join(' ')))
        ?? (HONORIFICS.has(items[index] ?? '') ? 1 : 0)
      if (!size) return false
      index += size
    }
    return true
  }
  text = pieces.find(piece => hasLetter(piece) && !onlyTitles(piece)) ?? pieces.find(hasLetter) ?? pieces[0] ?? ''
  text = text.replace(NOT_NAME_CHAR, ' ').replace(ORPHAN_MARK, '$1')
  const words = text.split(/\s+/)
    .map(word => {
      // Giữ dấu chấm / dấu nháy sau một chữ cái ("Nguyễn V. An", tên Ê Đê "Kpă H' Ya"); còn lại bỏ ' . ở hai đầu từ ("Lan." -> "Lan").
      const bare = word.replace(/^['.]+|['.]+$/g, '')
      if (Array.from(bare).length !== 1 || !HAS_LETTER.test(bare)) return bare
      return /\.$/.test(word) ? `${bare}.` : /'$/.test(word) ? `${bare}'` : bare
    })
    .filter(word => HAS_LETTER_OR_DIGIT.test(word))
  return words.join(' ')
}

/** Tên giữ chỗ (SĐT, số, email, link, "Khách hàng 05872", "Người dùng Facebook"): không dùng làm Tên / Họ / Tên đệm. */
export function isPlaceholderPersonName(raw: unknown): boolean {
  return isPlaceholderCleaned(cleanPersonName(raw))
}

function isPlaceholderCleaned(text: string): boolean {
  if (!HAS_LETTER.test(text)) return true
  return PLACEHOLDER_NAME.test(stripMarks(text).toLowerCase())
}

const isNumberWord = (word: string): boolean => !HAS_LETTER.test(word)

/** Từ chữ cuối kéo dài ("Yếnn", "Linhh", "Anhhh", "Nhii"): từ không phải âm tiết thì bỏ dần chữ lặp ở cuối, lấy âm tiết dài nhất từ hai chữ
 * cái ("Huuu" -> Huu). Chữ lặp là nguyên âm không dấu thanh đứng sau chính nguyên âm đó có dấu thanh thì bỏ cả ("Túuuu" -> Tú, không
 * phải "Túu"; "Lưuu" vẫn ra Lưu vì ư khác u). Không làm với tên tiếng Anh, chữ viết tắt hay gặp ("Lee", "Lynn", "Matt", "Acc"). */
const NOT_ELONGATED = new Set(['lee', 'boo', 'bee', 'see', 'tee', 'zoo', 'too', 'moo', 'coo', 'acc', 'lynn', 'matt', 'mee', 'vee', 'micc'])
const TONE_MARKS = /[\u0300\u0301\u0303\u0309\u0323]/gu
const withoutTone = (char: string): string => char.normalize('NFD').replace(TONE_MARKS, '').normalize('NFC').toLocaleLowerCase('vi-VN')
const collapseElongated = (word: string): string => {
  if (NOT_ELONGATED.has(word.toLocaleLowerCase('vi-VN'))) return word
  const chars = Array.from(word)
  const low = (index: number): string => (chars[index] ?? '').toLocaleLowerCase('vi-VN')
  const last = low(chars.length - 1)
  if (!HAS_LETTER.test(last)) return word
  let start = chars.length - 1
  while (start > 0 && low(start - 1) === last) start -= 1
  const before = low(start - 1)
  // Nguyên âm có dấu thanh rồi chính nó không dấu thanh không có trong tiếng Việt ("Túu", "Thịi"), kể cả khi trông như âm tiết.
  if (start >= 2 && before !== last && withoutTone(before) === last) {
    const toned = chars.slice(0, start).join('')
    return isSyllable(toned) ? toned : word
  }
  if (isSyllable(word)) return word
  for (let size = chars.length - 1; size >= Math.max(2, start + 1); size -= 1) {
    const short = chars.slice(0, size).join('')
    if (isSyllable(short)) return short
  }
  return word
}

export function splitPersonName(raw: unknown): PersonNameParts {
  return splitName(raw, false)
}

/** `assumeMarks`: so họ như tên có dấu dù chữ không có dấu (phần trước tên tỉnh viết có dấu). */
function splitName(raw: unknown, assumeMarks: boolean): PersonNameParts {
  const cleaned = cleanPersonName(raw)
  if (isPlaceholderCleaned(cleaned)) return { first: '', middle: '', last: '', kind: 'empty' }

  // Bỏ phần không phải tên ở hai đầu, lặp tới khi không đổi: đuôi gắn thêm, chức danh nghề và số ở cuối ("Lan 1990", "An HN", "Lan Giáo Viên"),
  // danh xưng, chức danh nghề và số ở đầu ("Chị Lan", "A A Quỳnh", "Bác Sĩ Thanh"). Luôn giữ lại ít nhất một từ.
  let words = cleaned.split(' ')
  let from = 0
  let to = words.length
  const word = (index: number): string => words[index] ?? ''
  // Số từ của chức danh nghề ở đầu (atEnd = false) hoặc cuối đoạn [from, to), 0 nếu không có; luôn chừa ít nhất một từ.
  const titleLength = (atEnd: boolean): number => {
    for (const length of [3, 2, 1]) {
      if (to - from <= length) continue
      const part = atEnd ? words.slice(to - length, to) : words.slice(from, from + length)
      const key = stripMarks(part.join(' ')).toLowerCase().replace(/\./g, '')
      if (isJobTitle(part.join(' ')) && !(atEnd && HEAD_ONLY_TITLES.has(key))) return length
    }
    return 0
  }
  for (let changed = true; changed;) {
    changed = false
    while (to - from > 1 && (TRAILING_TAGS.has(stripMarks(word(to - 1)).toLowerCase()) || UNMARKED_TRAILING_TAGS.has(lower(word(to - 1)))
      || isNumberWord(word(to - 1)))) { to -= 1; changed = true }
    for (let length = titleLength(true); length; length = titleLength(true)) { to -= length; changed = true }
    while (to - from > 1) {
      const title = titleLength(false)
      if (title) { from += title; changed = true; continue }
      const head = word(from)
      const next = lower(word(from + 1)).replace(/['.]/g, '')
      const honorific = HONORIFICS.has(lower(head).replace(/\./g, '')) && (next.length > 1 || HONORIFICS.has(next))
      if (!honorific && !isNumberWord(head)) break
      from += 1
      changed = true
    }
  }
  words = words.slice(from, to)
  // Chữ cuối kéo dài ("Võ Phi Yếnn", "Đoàn Mai Linhh"): tách bản đã bỏ chữ lặp, chỉ nhận khi ra tên có họ; còn lại làm như cũ, giữ đúng chữ khách viết.
  const collapsed = words.map(collapseElongated)
  if (collapsed.some((item, index) => item !== words[index])) {
    const parts = splitName(collapsed.join(' '), assumeMarks)
    if (parts.kind === 'surname_first' || parts.kind === 'surname_last') return parts
  }
  // "Ý" / "Y" đứng cuối (sau khi bỏ đuôi) là tên một chữ, không phải chữ viết tắt: bỏ dấu chấm ("Nguyễn Như Ý.", "Lê Công Ý. 1990" -> Ý).
  if (/^[YÝyý]\.$/.test(words[words.length - 1] ?? '')) words[words.length - 1] = (words[words.length - 1] ?? '').slice(0, -1)
  // Tên tỉnh / thành phố ở cuối (3 hoặc 2 từ, có thể hai nơi liền nhau): tách phần còn lại khi phần đó từ 1 tới 3 từ và ra tên người
  // (có họ, hoặc một âm tiết tiếng Việt không phải danh từ chung): "Phan Cường Quảng Ninh" -> Cường, "Hùng Đà Nẵng" -> Hùng. Còn lại giữ
  // cả tên như cũ ("Xây Dựng Hà Nội", "Minh Hoàng Sài Gòn", "Review Đà Nẵng", "Đỗ Quang Dự Án Hải Phòng"). Một họ phổ biến còn lại một
  // mình thì không bỏ ("Nguyễn Hạ Long"), trừ "Trinh" viết không dấu là tên ("Trinh Quảng Ninh" -> Trinh).
  let placeEnd = words.length
  for (let found = true; found;) {
    found = false
    for (const length of [3, 2]) {
      const part = words.slice(placeEnd - length, placeEnd).join(' ')
      const key = lower(part)
      if (placeEnd - length < 1 || (!PLACE_TAILS.has(key) && !(stripMarks(part) === part && UNMARKED_PLACE_TAILS.has(key)))) continue
      placeEnd -= length
      found = true
      break
    }
  }
  const placeRest = words.slice(0, placeEnd)
  // Có tên tỉnh ở cuối mà phần trước không nhận ra tên người: giữ cả tên, không tách cả cụm ("Mai Anh Hà Nội" không ra Tên "Nội").
  let placeUnparsed = false
  if (placeEnd < words.length && placeRest.length <= 3
    && !(placeRest.length === 1 && STRONG_SURNAMES.some(name => lower(name) === lower(placeRest[0] ?? '')
      || (stripMarks(placeRest[0] ?? '') === placeRest[0] && name !== 'Trịnh' && stripMarks(name).toLowerCase() === lower(placeRest[0] ?? ''))))) {
    const restText = placeRest.join(' ')
    const placeText = words.slice(placeEnd).join(' ')
    const hasSurname = (parts: PersonNameParts): boolean => parts.kind === 'surname_first' || parts.kind === 'surname_last'
    let parts = splitName(restText, assumeMarks)
    // Phần trước không dấu mà tên tỉnh có dấu: người viết có dùng dấu, thử so họ có dấu ("Phan Trinh Sài Gòn" -> Trinh, không phải họ Trịnh).
    if (!hasSurname(parts) && !assumeMarks && stripMarks(restText) === restText && stripMarks(placeText) !== placeText) {
      const marked = splitName(restText, true)
      if (hasSurname(marked)) parts = marked
    }
    const singleOk = parts.kind === 'single' && isSyllable(parts.first) && !NOT_GIVEN_SINGLE.has(lower(parts.first))
    if (hasSurname(parts) || singleOk) return parts
    placeUnparsed = true
  }
  let text = words.join(' ')
  const keepWhole = (): PersonNameParts => ({ first: text, middle: '', last: '', kind: 'kept_whole' })
  if (/\d/.test(text) || /\?/.test(text)) return keepWhole()
  if (NOT_LATIN_CHAR.test(text.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))) return keepWhole()
  // "Nguyễn Việt Nam", "Trần Minh Việt Nam", "Việt Nam Lê", "Lê Việt Nam Hùng" là tên người: "Việt Nam" đi cùng một họ (cuối tên,
  // ngay sau họ, hoặc đứng trước họ phổ biến) không tính là chữ kinh doanh; phần còn lại vẫn xét ("Phạm Việt Nam Group").
  const plain = (item: string): string => stripMarks(item).toLowerCase()
  const vietNamAt = (index: number): boolean => plain(`${words[index] ?? ''} ${words[index + 1] ?? ''}`) === 'viet nam'
  let businessText = text
  if (words.length >= 3 && vietNamAt(words.length - 2) && SURNAMES.some(name => plain(name) === plain(words[0] ?? ''))) businessText = words.slice(0, -2).join(' ')
  else if (words.length === 3 && vietNamAt(0) && STRONG_SURNAMES.some(name => plain(name) === plain(words[2] ?? ''))) businessText = words[2] ?? ''
  else if (words.length >= 4 && vietNamAt(1) && SURNAMES.some(name => plain(name) === plain(words[0] ?? ''))) businessText = [words[0], ...words.slice(3)].join(' ')
  // "Nguyễn Văn Hóa" là tên người (Văn + tên Hóa): "Văn Hóa" ngay sau họ không tính là chữ kinh doanh "văn hóa".
  else if (words.length >= 3 && plain(`${words[1]} ${words[2]}`) === 'van hoa' && SURNAMES.some(name => stripMarks(words[0] ?? '') === words[0]
    ? plain(name) === plain(words[0] ?? '') : lower(name) === lower(words[0] ?? ''))) {
    businessText = [words[0], ...words.slice(3)].join(' ')
  }
  if (BUSINESS_WORDS.test(businessText)) return keepWhole()

  const at = (index: number): string => words[index] ?? ''
  // Một chữ không có nguyên âm là chữ viết tắt ("NTQ"): giữ đúng như khách viết.
  if (words.length === 1 && !hasVowel(at(0))) return keepWhole()
  if (words.every(item => item === item.toLocaleUpperCase('vi-VN')) || words.every(item => item === lower(item))) words = words.map(capitalize)
  text = words.join(' ')
  if (placeUnparsed) return keepWhole()
  // "Mẹ" giữa tên là ghi chú "mẹ của bé ..." ("Lê Thắm Mẹ Hương Giang", "Kim Mẹ Bảo Đan"): phần trước "Mẹ" ra tên người có họ thì lấy phần
  // đó, không thì giữ cả tên (không lấy tên bé làm Tên).
  const motherAt = words.findIndex((item, index) => index > 0 && lower(item) === 'mẹ')
  if (motherAt > 0) {
    const hasSurname = (parts: PersonNameParts | null): boolean => Boolean(parts && (parts.kind === 'surname_first' || parts.kind === 'surname_last'))
    const beforeText = words.slice(0, motherAt).join(' ')
    let before = motherAt <= 3 ? splitName(beforeText, assumeMarks) : null
    // Phần trước "Mẹ" không dấu: người viết có dùng dấu ("Mẹ"), thử so họ có dấu ("Phan Trinh Mẹ Bin" -> Trinh, không phải họ Trịnh).
    if (before && !hasSurname(before) && !assumeMarks && stripMarks(beforeText) === beforeText) {
      const marked = splitName(beforeText, true)
      if (hasSurname(marked)) before = marked
    }
    return before && hasSurname(before) ? before : keepWhole()
  }
  if (words.length === 1) return { first: at(0), middle: '', last: '', kind: 'single' }
  if (words.length > 5) return keepWhole()
  if (words.some(item => item.replace(/['.]/g, '').length === 1 && !/^[YÝyý]$/.test(item.replace(/['.]/g, '')))) return keepWhole()
  if (words.slice(1).some(item => MID_HONORIFICS.has(lower(item)))) return keepWhole()

  // Tên có dấu thì so họ có dấu ("Hương Nguyên" không phải họ Nguyễn); tên không dấu thì so không dấu.
  const withMarks = assumeMarks || stripMarks(text) !== text
  const same = (word: string, name: string): boolean => withMarks
    ? lower(word) === lower(name)
    : stripMarks(word).toLowerCase() === stripMarks(name).toLowerCase()
  const inList = (word: string, list: readonly string[]): boolean => list.some(name => same(word, name))
  // Tên đã tách: từ viết thường hết hoặc HOA hết (từ 2 chữ cái) đổi về hoa chữ đầu ("Lê thi nga" -> Nga, "Ho Tung NHIN" -> Nhin).
  const tidy = (part: string): string => part.split(' ')
    .map(item => item && (item === lower(item) || (item.length > 1 && item === item.toLocaleUpperCase('vi-VN'))) ? capitalize(item) : item).join(' ')
  const named = (parts: PersonNameParts): PersonNameParts => ({ ...parts, first: tidy(parts.first), middle: tidy(parts.middle), last: tidy(parts.last) })
  const surnameFirst = (lastCount: number): PersonNameParts => {
    const given = words.slice(lastCount)
    // Tên ghép hai chữ kết thúc bằng "Anh" ("Nguyễn Tuấn Anh" -> Tuấn Anh), trừ khi chữ trước là Văn / Thị đứng ngay sau họ
    // ("Nguyễn Văn Anh" -> Anh; "Nguyen Thi Van Anh" -> Van Anh vì Văn / Thị đã có ở trước). Có dấu thì Văn / Thị trước "Anh"
    // không bao giờ là tên ghép, kể cả sau hai họ ("Lê Nguyễn Thị Anh" -> Anh); không dấu thì "Van" có thể là Vân, làm như cũ.
    const twoWord = given.length >= 2 && inList(given[given.length - 1] ?? '', TWO_WORD_GIVEN_LAST)
      && !((given.length === 2 || withMarks) && inList(given[given.length - 2] ?? '', WESTERN_MIDDLE))
    const firstCount = twoWord ? 2 : 1
    return named({
      last: words.slice(0, lastCount).join(' '),
      middle: given.slice(0, given.length - firstCount).join(' '),
      first: given.slice(given.length - firstCount).join(' '),
      kind: 'surname_first'
    })
  }

  for (const compound of COMPOUND_SURNAMES) {
    const parts = compound.split(' ')
    if (words.length > parts.length && parts.every((part, index) => same(at(index), part))) return surnameFirst(parts.length)
  }

  const head = at(0)
  const tail = at(words.length - 1)
  const second = at(1)
  // Họ phổ biến viết không dấu đứng đầu tên có dấu ("Nguyen Thị Hằng") vẫn so không dấu. Chỉ họ phổ biến (và "Hoang", "Duong", "Ho"):
  // từ không dấu khác hay là tên riêng viết đúng ("Ly Đào", "Phi Hùng", "Trinh Nguyễn").
  const looseHead = withMarks && stripMarks(head) === head && STRONG_SURNAMES.concat(UNMARKED_HEAD_SURNAMES)
    .some(name => name !== 'Trịnh' && stripMarks(name).toLowerCase() === lower(head))
  const headIn = (list: readonly string[]): boolean => looseHead
    ? list.some(name => stripMarks(name).toLowerCase() === lower(head))
    : inList(head, list)
  // Họ phổ biến đứng cuối, chữ đầu không phải họ phổ biến: "Lan Trần", "Ngọc Ánh Phạm", "An Văn Nguyễn".
  // "Tạ Văn Đoàn", "Quản Thị Lê": họ (không phải họ hay làm tên) + Văn / Thị + họ cũng làm tên là thứ tự Việt, không phải thứ tự Tây.
  const surnameVanThi = words.length === 3 && inList(second, WESTERN_MIDDLE) && headIn(SURNAMES) && !headIn(WEAK_SURNAMES) && !inList(tail, NOT_GIVEN_SURNAMES)
  // Họ + tên đệm + họ hay làm tên ("Lý Hoàng Vũ", "Hoàng Văn Vũ", "Tạ Minh Vũ" -> Vũ): thứ tự Việt. Chữ đầu là họ hay làm tên hoặc
  // tên nữ hay đứng trước họ ("Phương Lan Vũ", "Kim Chi Vũ", "Mai Hương Vũ"), hay chữ giữa là "Anh" ("Hà Anh Vũ"), thì làm như cũ.
  const surnameThenAlsoGiven = words.length === 3 && inList(tail, STRONG_ALSO_GIVEN) && headIn(SURNAMES)
    && !headIn(GIVEN_LIKE_SURNAMES) && !headIn(FEMALE_GIVEN_SURNAMES) && !inList(second, TWO_WORD_GIVEN_LAST)
  if (words.length <= 3 && inList(tail, STRONG_SURNAMES) && !headIn(STRONG_SURNAMES) && !surnameVanThi && !surnameThenAlsoGiven) {
    const westParts = (): PersonNameParts => {
      if (words.length === 2) return named({ first: head, middle: '', last: tail, kind: 'surname_last' })
      if (inList(second, WESTERN_MIDDLE)) return named({ first: head, middle: second, last: tail, kind: 'surname_last' })
      if (inList(second, TWO_WORD_GIVEN_LAST)) return named({ first: `${head} ${second}`, middle: '', last: tail, kind: 'surname_last' })
      // Chữ giữa cũng là họ phổ biến: tên đứng đầu, sau là hai họ ("Loan Nguyễn Trần", "Manh Bui Nguyen", "Minh Nguyen Dinh" -> Loan,
      // Manh, Minh). Tên viết không dấu thì bỏ qua họ hay làm tên ở chỗ này ("Bao Tran Nguyen" = Nguyễn Bảo Trân; "Xuan Truong Nguyen").
      if (inList(second, STRONG_SURNAMES) && !inList(second, STRONG_ALSO_GIVEN) && (withMarks || !inList(second, UNMARKED_MIDDLE_GIVEN_SURNAMES))) {
        return named({ first: head, middle: second, last: tail, kind: 'surname_last' })
      }
      return named({ first: second, middle: head, last: tail, kind: 'surname_last' })
    }
    const parts = westParts()
    // Tên không có nguyên âm là chữ viết tắt ("Hg Nguyen", "Jpk Võ", "DVDL Huỳnh Lê"): không tách.
    return parts.first.split(' ').every(hasVowel) ? parts : { first: text, middle: '', last: '', kind: 'no_surname' }
  }

  // Hai họ phổ biến liền nhau ("Lê Nguyễn", "Phạm Phạm"): không biết chữ nào là họ, giữ cả tên.
  if (words.length === 2 && headIn(STRONG_SURNAMES) && inList(tail, STRONG_SURNAMES) && !inList(tail, STRONG_ALSO_GIVEN)) {
    return { first: text, middle: '', last: '', kind: 'no_surname' }
  }
  // Tên đứng trước họ, ngay sau họ là Văn / Thị ("Hiền Trần Thị", "Phương Lê Văn", "Hà Phạm Thị Thanh" = Phạm Thị Thanh Hà):
  // Văn / Thị chỉ đứng ngay sau họ, nên chữ thứ hai là họ, chữ đầu là tên. Chữ đầu là họ phổ biến thì không biết ("Lê Nguyễn Thị Hoa");
  // tên bốn chữ mà chữ đầu là họ (trừ họ hiếm hay làm tên) có thể là hai họ ("Tô Huỳnh Văn Lộc" -> Lộc), làm như cũ. Tên không dấu, chữ đầu
  // là họ, chữ thứ hai là họ trùng tên đệm hay gặp ("Ha Dinh Van Nam" = Hà Đình Văn Nam) cũng làm như cũ.
  const secondSurnameSure = withMarks || !inList(second, UNMARKED_MIDDLE_GIVEN_SURNAMES) || !headIn(SURNAMES)
  // Tên gọi rồi tới họ tên đầy đủ, chữ đầu lặp đúng chữ cuối ("Minh Trần Đức Minh", "Thu Ngô Thị Thu" = Ngô Thị Thu): tách phần sau.
  // Chữ đầu là họ phổ biến thì là họ lặp lại ("Lê Hoàng Tín Lê"), làm như cũ.
  if (words.length === 4 && lower(head) === lower(tail) && inList(second, STRONG_SURNAMES) && secondSurnameSure
    && !headIn(STRONG_SURNAMES) && words.every(isSyllable)) {
    return named({ first: tail, middle: at(2), last: second, kind: 'surname_first' })
  }
  // Tên hai chữ viết trước họ, cuối là Văn / Thị ("Ngọc Diệp Nguyễn Thị" = Nguyễn Thị Ngọc Diệp, "Hong Nhung Bui Thi"): Văn / Thị không
  // đứng cuối tên, nên đảo về họ + Văn / Thị + tên rồi tách. Tên không dấu mà chữ đầu là họ phổ biến thì có thể là tên thường
  // ("Nguyen Ngoc Le Van" = Nguyễn Ngọc Lệ Vân), làm như cũ; có dấu mà chữ thứ hai là Văn / Thị ("Lê Thị Mai Văn") cũng vậy.
  if (words.length === 4 && inList(at(2), SURNAMES) && inList(at(3), WESTERN_MIDDLE) && !inList(head, WESTERN_MIDDLE)
    && (withMarks ? !inList(second, WESTERN_MIDDLE) : !headIn(STRONG_SURNAMES) && !(inList(second, WESTERN_MIDDLE) && headIn(SURNAMES)))
    && words.every(isSyllable)) {
    const parts = splitName([at(2), at(3), head, second].join(' '), withMarks)
    if (parts.kind === 'surname_first') return { ...parts, kind: 'surname_last' }
  }
  // Văn / Thị đứng đầu, họ phổ biến đứng cuối, tên bốn chữ ("Thị Lan Phương Nguyễn" = Nguyễn Thị Lan Phương, "Thi Tuyet Nhung Tran"):
  // Văn / Thị chỉ đứng ngay sau họ, nên đưa họ lên đầu rồi tách. Họ cuối cũng hay làm tên ("Vũ"), hai chữ giữa có họ phổ biến, chữ thứ
  // hai là Văn / Thị, hay chữ thứ ba có dấu là Văn / Thị, thì làm như cũ. Không dấu thì "Van Anh" ở đầu là tên Vân Anh, cũng làm như cũ.
  if (words.length === 4 && inList(head, WESTERN_MIDDLE) && inList(tail, STRONG_SURNAMES) && !inList(tail, STRONG_ALSO_GIVEN)
    && !inList(second, STRONG_SURNAMES) && !inList(at(2), STRONG_SURNAMES) && !inList(second, WESTERN_MIDDLE)
    && (withMarks ? !inList(at(2), WESTERN_MIDDLE) : !inList(second, TWO_WORD_GIVEN_LAST)) && words.every(isSyllable)) {
    const parts = splitName([tail, head, second, at(2)].join(' '), withMarks)
    if (parts.kind === 'surname_first') return { ...parts, kind: 'surname_last' }
  }
  if ((words.length === 3 || (words.length === 4 && (!headIn(SURNAMES) || headIn(GIVEN_LIKE_SURNAMES))))
    && inList(second, STRONG_SURNAMES) && inList(at(2), WESTERN_MIDDLE) && secondSurnameSure
    && !headIn(STRONG_SURNAMES) && !inList(head, WESTERN_MIDDLE) && words.every(isSyllable)) {
    return named({ first: head, middle: words.slice(2).join(' '), last: second, kind: 'surname_last' })
  }
  // Tên hai chữ rồi hai họ, họ cuối không làm tên ("Kim Loan Võ Nguyễn" = Nguyễn Võ Kim Loan -> Loan, "Phương Anh Đặng Đỗ" -> Phương Anh):
  // đảo về họ cuối + họ thứ ba + tên rồi tách như thứ tự Việt. Chỉ khi có dấu; chữ đầu là họ phổ biến, hay một trong hai chữ đầu là họ
  // phổ biến / Văn / Thị, thì làm như cũ.
  if (words.length === 4 && withMarks && !headIn(STRONG_SURNAMES) && inList(at(2), STRONG_SURNAMES) && !inList(at(2), STRONG_ALSO_GIVEN)
    && inList(tail, NOT_GIVEN_SURNAMES) && !inList(second, STRONG_SURNAMES) && !inList(head, WESTERN_MIDDLE) && !inList(second, WESTERN_MIDDLE)
    && words.every(isSyllable)) {
    const parts = splitName([tail, at(2), head, second].join(' '), withMarks)
    if (parts.kind === 'surname_first') return { ...parts, kind: 'surname_last' }
  }
  // Họ hiếm hay làm tên đứng trước một họ phổ biến, tên ba chữ: tên đứng trước họ ("Hùng Trần Đức" -> Hùng).
  if (words.length === 3 && headIn(GIVEN_LIKE_SURNAMES) && inList(second, STRONG_SURNAMES) && secondSurnameSure && words.every(isSyllable)) {
    return named({ first: head, middle: at(2), last: second, kind: 'surname_last' })
  }
  // Tên không dấu hai chữ: chỉ nhận họ phổ biến (và "Ho") ở đầu. Họ hiếm bỏ dấu trùng tên / tên gọi hay gặp ("Hau" = Hậu, "Diem" = Diễm,
  // "Be" = Bé, "Mong" = Mộng, "Lang Thang"), giữ cả tên.
  const headIsSurname = headIn(SURNAMES) && (!headIn(WEAK_SURNAMES) || words.length >= 3)
    && (withMarks || words.length >= 3 || inList(head, STRONG_SURNAMES.concat(UNMARKED_HEAD_SURNAMES)))
  // Tên từ 4 chữ có họ ở đầu, chữ cuối là họ không làm tên (hoặc lặp đúng họ ở đầu, họ đó không hay làm tên, chữ thứ hai không phải
  // họ phổ biến), chữ trước nó không phải họ: chữ cuối là họ ghi thêm, bỏ đi ("Vũ Việt Cường Ngô" -> Cường, "Pham Thu Hang Pham" -> Hang,
  // "Phan Văn Thành Phan" -> Thành; "Lâm Thành Bảo Lâm" giữ Lâm). Tên không dấu thì bỏ qua họ trùng tên hay gặp ("Tran" = Trân).
  // Tên ba chữ chỉ bỏ chữ cuối khi đó là họ không làm tên và chữ giữa không phải Văn / Thị, không phải họ phổ biến (trừ họ cũng hay làm tên)
  // ("Lê Sang Nguyễn" -> Sang, "Lê Vũ Nguyễn" -> Vũ; "Vũ Minh Vũ" giữ). Ba chữ đều là họ phổ biến ("Lê Phạm Nguyễn"): giữ cả tên.
  const tailRepeatsHead = lower(tail) === lower(head) && !headIn(WEAK_SURNAMES) && !inList(second, STRONG_SURNAMES)
  const tailIsExtra = words.length >= 4
    ? (inList(tail, NOT_GIVEN_SURNAMES) || tailRepeatsHead) && !inList(at(words.length - 2), STRONG_SURNAMES)
    : words.length === 3 && inList(tail, NOT_GIVEN_SURNAMES) && !inList(second, WESTERN_MIDDLE)
      && (!inList(second, STRONG_SURNAMES) || inList(second, STRONG_ALSO_GIVEN))
  if (headIsSurname && words.length === 3 && headIn(STRONG_SURNAMES) && inList(tail, NOT_GIVEN_SURNAMES) && inList(second, STRONG_SURNAMES)
    && !inList(second, STRONG_ALSO_GIVEN) && withMarks) return { first: text, middle: '', last: '', kind: 'no_surname' }
  if (headIsSurname && tailIsExtra && (withMarks || !inList(tail, UNMARKED_AMBIGUOUS_SURNAMES))) words = words.slice(0, -1)
  if (headIsSurname) return words.every((item, index) => isSyllable(item) || (index === 0 && inList(item, SURNAME_ABBREVIATIONS))) ? surnameFirst(1) : keepWhole()
  // "Văn" / "Thị" chỉ đứng ngay sau họ: chữ đầu là họ dù không có trong danh sách (họ hiếm "Cầm Thị Huyền Trang", "Danh Thị Vanh",
  // gõ sai "Nguyên Văn Tuấn"). Chữ cuối là họ phổ biến thì là thứ tự Tây ("Vân Thị Nhật Nguyễn"), giữ như cũ.
  if (words.length >= 3 && inList(second, WESTERN_MIDDLE) && !inList(tail, STRONG_SURNAMES) && words.every(isSyllable)) return surnameFirst(1)
  return { first: text, middle: '', last: '', kind: 'no_surname' }
}
