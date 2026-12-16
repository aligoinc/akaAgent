// Bảng lệnh Ctrl K / ⌘K: tìm không dấu và đọc việc khách gõ ("tạm dừng zalo hoa"). Hàm thuần, không gọi DB.
// Kiểm: node scripts/ui-speed-fe/command-palette-smoke.cjs

export type PaletteVerb = 'pause' | 'resume' | 'edit' | 'clone' | 'open'

export const PALETTE_VERBS: ReadonlyArray<{ verb: PaletteVerb; label: string; words: readonly string[] }> = [
  { verb: 'pause', label: 'Tạm dừng', words: ['tam dung', 'dung lai', 'dung'] },
  { verb: 'resume', label: 'Chạy tiếp', words: ['chay tiep', 'tiep tuc', 'chay lai', 'bat lai'] },
  { verb: 'edit', label: 'Sửa', words: ['sua'] },
  { verb: 'clone', label: 'Nhân bản', words: ['nhan ban', 'sao chep'] },
  { verb: 'open', label: 'Mở', words: ['mo', 'xem'] }
]

/** Chữ thường, bỏ dấu, đ → d, gộp khoảng trắng: "Tạm  Dừng Đơn" → "tam dung don". */
export function foldText(text: string): string {
  return String(text || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/** Tách việc ở đầu câu: "tạm dừng zalo hoa" → pause + "zalo hoa". Không có việc thì verb null, rest là cả câu. */
export function parsePaletteQuery(text: string): { verb: PaletteVerb | null; rest: string } {
  const folded = foldText(text)
  let best: { verb: PaletteVerb; length: number } | null = null
  for (const entry of PALETTE_VERBS) {
    for (const word of entry.words) {
      if ((folded === word || folded.startsWith(`${word} `)) && (!best || word.length > best.length)) best = { verb: entry.verb, length: word.length }
    }
  }
  if (!best) return { verb: null, rest: folded }
  return { verb: best.verb, rest: folded.slice(best.length).trim() }
}

/**
 * Điểm khớp của một mục: mọi từ khách gõ phải có trong tên hoặc từ khoá (không dấu). 0 = không khớp.
 * Tên bắt đầu bằng cả câu gõ đứng đầu, rồi tới tên có từ bắt đầu bằng từ đầu tiên, rồi các mục chỉ chứa.
 */
export function scorePaletteMatch(query: string, text: string, keywords = ''): number {
  const q = foldText(query)
  if (!q) return 1
  const name = foldText(text)
  const haystack = `${name} ${foldText(keywords)}`
  const tokens = q.split(' ')
  if (!tokens.every(token => haystack.includes(token))) return 0
  if (name === q) return 120
  if (name.startsWith(q)) return 100
  if (name.split(/[^a-z0-9]+/).some(word => word.startsWith(tokens[0]))) return 70
  return name.includes(tokens[0]) ? 50 : 30
}

/** Xếp mục theo điểm, giữ thứ tự cũ khi bằng điểm; bỏ mục không khớp. */
export function rankPalette<T>(items: readonly T[], query: string, read: (item: T) => { text: string; keywords?: string }, limit = 8): T[] {
  return items
    .map((item, index) => {
      const view = read(item)
      return { item, index, score: scorePaletteMatch(query, view.text, view.keywords) }
    })
    .filter(entry => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map(entry => entry.item)
}

/** Việc nào làm được với chiến dịch ở trạng thái này (giống luật nút trên dòng). */
export function paletteVerbAllowed(verb: PaletteVerb, status: string): boolean {
  if (verb === 'pause') return status === 'chờ xử lý' || status === 'đang chạy'
  if (verb === 'resume') return status === 'tạm dừng'
  if (verb === 'edit') return status === 'chờ xử lý' || status === 'đang chạy' || status === 'tạm dừng'
  return true
}

export const PALETTE_TEXT = {
  placeholder: 'Tìm chiến dịch, tài khoản, màn hình hoặc gõ việc muốn làm',
  empty: 'Không thấy kết quả. Thử gõ tên chiến dịch hoặc tên tài khoản.',
  hint: '↑↓ chọn, Enter mở, Esc đóng, Ctrl N tạo chiến dịch',
  hintMac: '↑↓ chọn, Enter mở, Esc đóng, ⌘N tạo chiến dịch'
} as const
