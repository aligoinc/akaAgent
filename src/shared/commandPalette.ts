// Bảng lệnh Ctrl K / ⌘K: tìm không dấu và đọc việc khách gõ ("tạm dừng zalo hoa"). Hàm thuần, không gọi DB.
// Kiểm: node scripts/ui-speed-fe/command-palette-smoke.cjs

export type PaletteVerb = 'pause' | 'resume' | 'edit' | 'clone' | 'open'

/** `words`: cách gõ không dấu; `accented`: cách gõ có dấu. Gõ có dấu khác ("Dũng", "Sữa", "mơ") thì không phải việc. */
export const PALETTE_VERBS: ReadonlyArray<{ verb: PaletteVerb; label: string; words: readonly string[]; accented: readonly string[] }> = [
  { verb: 'pause', label: 'Tạm dừng', words: ['tam dung', 'dung lai', 'dung'], accented: ['tạm dừng', 'dừng lại', 'dừng'] },
  { verb: 'resume', label: 'Chạy tiếp', words: ['chay tiep', 'tiep tuc', 'chay lai', 'bat lai'], accented: ['chạy tiếp', 'tiếp tục', 'chạy lại', 'bật lại'] },
  { verb: 'edit', label: 'Sửa', words: ['sua'], accented: ['sửa'] },
  { verb: 'clone', label: 'Nhân bản', words: ['nhan ban', 'sao chep'], accented: ['nhân bản', 'sao chép'] },
  { verb: 'open', label: 'Mở', words: ['mo', 'xem'], accented: ['mở', 'xem'] }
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

/**
 * Tách việc ở đầu câu: "tạm dừng zalo hoa" → pause + "zalo hoa". Không có việc thì verb null, rest là cả câu (không dấu).
 * So theo đúng dấu khách gõ: "dừng" / "dung" là việc, "Dũng" (tên người) thì không (vòng kiểm thử 16/12/2026).
 */
export function parsePaletteQuery(text: string): { verb: PaletteVerb | null; rest: string } {
  const raw = String(text || '').normalize('NFC').toLocaleLowerCase('vi').replace(/\s+/g, ' ').trim()
  let best: { verb: PaletteVerb; length: number } | null = null
  for (const entry of PALETTE_VERBS) {
    for (const word of [...entry.words, ...entry.accented]) {
      if ((raw === word || raw.startsWith(`${word} `)) && (!best || word.length > best.length)) best = { verb: entry.verb, length: word.length }
    }
  }
  if (!best) return { verb: null, rest: foldText(raw) }
  return { verb: best.verb, rest: foldText(raw.slice(best.length)) }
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

export interface PaletteCampaignSource { id: number; name: string; status: string; /** Trạng thái · tài khoản, hiện dưới tên và dùng khi tìm việc. */ sub: string }
export interface PaletteAccountSource { id: number; name: string; isActive?: boolean; /** Tên nền tảng, để tìm. */ keywords: string; sub: string }
export interface PaletteScreenSource { key: string; label: string; keywords?: string }
export interface PaletteSource {
  campaigns: readonly PaletteCampaignSource[]
  accounts: readonly PaletteAccountSource[]
  screens: readonly PaletteScreenSource[]
}
export interface PaletteItem {
  key: string
  kind: 'verb' | 'create' | 'campaign' | 'account' | 'screen'
  group: string
  label: string
  sub?: string
  verb?: PaletteVerb
  campaignId?: number
  accountId?: number
  screenKey?: string
  createView?: 'quick' | 'full'
}

export const PALETTE_CREATE_ITEMS: readonly PaletteItem[] = [
  // Tạo chiến dịch mặc định mở form đầy đủ (anh yêu cầu 16/12/2026); Tạo nhanh là cách phụ.
  { key: 'create:full', kind: 'create', group: 'Việc', label: 'Tạo chiến dịch', sub: 'Form đầy đủ', createView: 'full' },
  { key: 'create:quick', kind: 'create', group: 'Việc', label: 'Tạo nhanh chiến dịch', sub: 'Dán danh sách, chọn tài khoản', createView: 'quick' }
]

/**
 * Danh sách của bảng lệnh theo câu khách gõ (thứ tự là thứ tự hiện).
 * - Việc trên chiến dịch ("Tạm dừng: <tên>") chỉ có khi khách gõ thêm tên sau việc; gõ mỗi "dừng" thì không có mục nào làm việc đó.
 * - Cả câu gõ khớp tên một chiến dịch / tài khoản ("Dừng chân quán") thì kết quả tìm tên đứng trước mục việc.
 */
export function buildPaletteItems(query: string, source: PaletteSource): PaletteItem[] {
  const { verb, rest } = parsePaletteQuery(query)
  const full = foldText(query)
  const liveAccounts = source.accounts.filter(account => account.isActive !== false)
  const nameWins = full !== '' && (
    rankPalette(source.campaigns, full, campaign => ({ text: campaign.name, keywords: `${campaign.id}` }), 1).length > 0
    || rankPalette(liveAccounts, full, account => ({ text: account.name, keywords: account.keywords }), 1).length > 0
  )
  const verbItems: PaletteItem[] = []
  if (verb && verb !== 'open' && rest) {
    const label = PALETTE_VERBS.find(entry => entry.verb === verb)?.label || ''
    const allowed = source.campaigns.filter(campaign => paletteVerbAllowed(verb, campaign.status))
    for (const campaign of rankPalette(allowed, rest, campaign => ({ text: campaign.name, keywords: campaign.sub }), 6)) {
      verbItems.push({ key: `verb:${campaign.id}`, kind: 'verb', group: 'Việc', label: `${label}: ${campaign.name}`, sub: campaign.sub, verb, campaignId: campaign.id })
    }
  }
  const search = verb === 'open' && !nameWins ? rest : full
  const found: PaletteItem[] = [...rankPalette(PALETTE_CREATE_ITEMS, search, item => ({ text: item.label, keywords: 'tao them chien dich moi' }), 2)]
  for (const campaign of rankPalette(source.campaigns, search, campaign => ({ text: campaign.name, keywords: `${campaign.id}` }), search ? 8 : 5)) {
    found.push({ key: `campaign:${campaign.id}`, kind: 'campaign', group: 'Chiến dịch', label: campaign.name, sub: campaign.sub, campaignId: campaign.id })
  }
  if (search) {
    for (const account of rankPalette(liveAccounts, search, account => ({ text: account.name, keywords: account.keywords }), 5)) {
      found.push({ key: `account:${account.id}`, kind: 'account', group: 'Tài khoản', label: account.name, sub: account.sub, accountId: account.id })
    }
  }
  for (const screen of rankPalette(source.screens, search, screen => ({ text: screen.label, keywords: screen.keywords }), search ? 5 : 8)) {
    found.push({ key: `screen:${screen.key}`, kind: 'screen', group: 'Màn hình', label: screen.label, screenKey: screen.key })
  }
  return verbItems.length && !nameWins ? [...verbItems, ...found] : [...found, ...verbItems]
}

export const PALETTE_TEXT = {
  placeholder: 'Tìm chiến dịch, tài khoản, màn hình hoặc gõ việc muốn làm',
  empty: 'Không thấy kết quả. Thử gõ tên chiến dịch hoặc tên tài khoản.',
  hint: '↑↓ chọn, Enter mở, Esc đóng, Ctrl N tạo chiến dịch',
  hintMac: '↑↓ chọn, Enter mở, Esc đóng, ⌘N tạo chiến dịch'
} as const
