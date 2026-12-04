import { splitPersonName, type PersonNameParts } from './personName.js'

/**
 * Nguồn tên cho #{FIRST_NAME} / #{LAST_NAME} / #{MIDDLE_NAME}: 'input_first' (theo SĐT, email, SMS: tên trong file trước) hoặc
 * 'target_first' (theo UID: tên Zalo thật, rồi tên hiển thị, rồi tên trong file). Không truyền thì tự chọn: data có UID là
 * 'target_first', còn lại 'input_first'.
 */
export type CampaignNameSource = 'input_first' | 'target_first'
export const CAMPAIGN_NAME_TOKENS = ['FIRST_NAME', 'LAST_NAME', 'MIDDLE_NAME'] as const
const NAME_TOKEN_PATTERN = /#\{(FIRST_NAME|LAST_NAME|MIDDLE_NAME)\}/
const EMPTY_NAME_MARK = '\u0000'

/** Chọn tên để tách: bỏ ô trống và ô chỉ có số (UID / SĐT dùng tạm làm tên hiển thị). */
export function pickCampaignPersonName(
  inputData: Record<string, unknown> | undefined,
  target: { displayName?: string; originalName?: string } | null | undefined,
  nameSource?: CampaignNameSource
): string {
  const inputName = String(inputData?.name ?? '').trim()
  const source = nameSource || (String(inputData?.uid ?? '').trim() ? 'target_first' : 'input_first')
  const candidates = source === 'input_first'
    ? [inputName, target?.originalName, target?.displayName]
    : [target?.originalName, target?.displayName, inputName]
  for (const candidate of candidates) {
    const text = String(candidate ?? '').trim()
    if (text && !/^\+?[\d\s.]+$/.test(text)) return text
  }
  return ''
}

/** Có dùng biến Tên / Họ / Tên đệm không (để chặn bộ chạy cũ, chặn kênh không hỗ trợ). */
export function hasCampaignNameTokens(value: unknown): boolean {
  return NAME_TOKEN_PATTERN.test(typeof value === 'string' ? value : JSON.stringify(value ?? ''))
}

/** Điền Tên / Họ / Tên đệm; biến rỗng thì bỏ thêm đúng một dấu cách bên cạnh ("Chào anh #{MIDDLE_NAME} An" -> "Chào anh An"). */
export function fillCampaignNameTokens(text: string, parts: PersonNameParts): string {
  if (!NAME_TOKEN_PATTERN.test(text)) return text
  const value = (token: string): string => (token === 'FIRST_NAME' ? parts.first : token === 'LAST_NAME' ? parts.last : parts.middle) || EMPTY_NAME_MARK
  return text
    .replace(/#\{(FIRST_NAME|LAST_NAME|MIDDLE_NAME)\}/g, (_, token: string) => value(token))
    .replace(/ ?\u0000+ ?/g, match => (match.startsWith(' ') && match.endsWith(' ') ? ' ' : ''))
}

/** Shared Zalo/Email token semantics. Formatting and opt-out adapters wrap text nodes. */
export function renderCampaignTemplateText(
  template: unknown,
  inputData: Record<string, unknown> | undefined,
  target: { displayName?: string; originalName?: string; phone?: string; gender?: unknown } | null | undefined,
  businessNow: Date | undefined,
  options: {
    spin: (text: string) => string
    phone: (...values: unknown[]) => string
    afterSpin?: (text: string) => string
    nameSource?: CampaignNameSource
  }
): string {
    const raw = options.spin(String(template ?? ''))
    if (!raw) return ''
    const formatDate = (format: string, offsetDays = 0): string => {
      if (!businessNow) {
        throw new Error('DB runtime clock is required for relative date template tokens')
      }
      const date = new Date(businessNow.getTime() + offsetDays * 24 * 60 * 60 * 1000)
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).formatToParts(date)
      const dateMap = Object.fromEntries(parts.map(part => [part.type, part.value])) as Record<string, string>
      return String(format || 'DD/MM/YYYY')
        .replace(/DD/g, dateMap.day || '')
        .replace(/MM/g, dateMap.month || '')
        .replace(/YYYY/g, dateMap.year || '')
        .replace(/YY/g, (dateMap.year || '').slice(-2))
    }

    const input = inputData || {}
    const getInput = (key: string): string => String(input[key] ?? '').trim()
    const renderPhone = (): string => options.phone(target?.phone, input.phone)
    const renderSex = (body: string): string => {
      const [male = '', female = '', unknown = ''] = String(body || '').split('-')
      const gender = target?.gender
      const normalized = String(gender ?? '').toLocaleLowerCase('vi-VN')
      if (gender === 0 || normalized === '0' || normalized === 'male' || normalized === 'nam') return male
      if (gender === 1 || normalized === '1' || normalized === 'female' || normalized === 'nữ' || normalized === 'nu') return female
      return unknown || male || female
    }

    const rendered = (options.afterSpin ? options.afterSpin(raw) : raw)
      .replace(/#\{(TODAY|TOMORROW|YESTERDAY)\(([^}]*)\)\}/g, (_, token, fmt) => {
        const offsetDays = token === 'TOMORROW' ? 1 : token === 'YESTERDAY' ? -1 : 0
        return formatDate(String(fmt || 'DD/MM/YYYY'), offsetDays)
      })
      .replace(/#\{SEX\{([^}]*)\}\}/g, (_, body) => renderSex(String(body || '')))
      .replace(/#\{FULL_NAME\}/g, target?.displayName || '')
      .replace(/#\{ORIGINAL_NAME\}/g, target?.originalName || '')
      .replace(/#\{INPUT_FULLNAME\}/g, getInput('name'))
      .replace(/#\{UID\}/g, getInput('uid'))
      .replace(/#\{PHONE\}/g, renderPhone())
      .replace(/#\{MOBILE\}/g, renderPhone())
      .replace(/#\{EMAIL\}/g, getInput('email'))
      .replace(/#\{INFO1\}/g, getInput('info1'))
      .replace(/#\{INFO2\}/g, getInput('info2'))
      .replace(/#\{INFO3\}/g, getInput('info3'))
      .replace(/#\{INFO4\}/g, getInput('info4'))
      .replace(/#\{INFO5\}/g, getInput('info5'))
    if (!NAME_TOKEN_PATTERN.test(rendered)) return rendered
    return fillCampaignNameTokens(rendered, splitPersonName(pickCampaignPersonName(input, target, options.nameSource)))
}
