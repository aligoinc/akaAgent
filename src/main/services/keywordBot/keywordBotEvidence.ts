/**
 * Ảnh + DOM trang Messenger lúc Bot từ khoá lỗi, lưu cùng kho với ảnh lỗi chiến dịch Facebook (errorScreenshots.ts): chỉ nằm trên máy khách,
 * giữ 14 ngày / 1 GB, chỉ gửi về khi có yêu cầu chẩn đoán (theo mã ảnh ở nhật ký lượt, hoặc theo khoảng giờ). Không chụp được thì bỏ qua.
 */
import type { WebContents } from 'electron'
import {
  PAGE_DOM_MAX_CHARS, PAGE_DOM_SCRIPT, PAGE_DOM_TIMEOUT_MS, evidenceAllowed, gzipErrorDom, saveErrorEvidence
} from '../../engineAdapters/facebook/errorScreenshots'
import { PageController } from '../../v2/runtime/pageController'

/** Ngắn hơn engine (5 giây): lúc thoát app, lượt gửi chỉ được chờ 5 giây để còn kịp báo kết quả. */
const JPEG_TIMEOUT_MS = 3_000

export interface KeywordBotEvidenceInput {
  accountId: number
  step: 'reply' | 'listen'
  code: string
  message: string | null
  blockName: string
}

async function within<T>(work: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([work, new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), ms) })])
  } catch {
    return null
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/** Đọc trên khung chính: `webContents.executeJavaScript` đợi trang hết "đang tải", mà trang lỗi thường đang treo ở đó. */
async function readDom(wc: WebContents): Promise<string | null> {
  const frame = wc.mainFrame
  if (!frame) return null
  const html = await within(frame.executeJavaScript(`(function () {\n${PAGE_DOM_SCRIPT}\n})()`, true) as Promise<unknown>, PAGE_DOM_TIMEOUT_MS)
  return typeof html === 'string' && html.length > 0 && html.length <= PAGE_DOM_MAX_CHARS ? html : null
}

function pageUrl(wc: WebContents): string {
  try {
    const url = new URL(wc.getURL())
    return `${url.origin}${url.pathname}`.slice(0, 300)
  } catch {
    return ''
  }
}

/** Trả mã ảnh; hết lượt của giờ này (5 lần mỗi tài khoản mỗi lý do), trang đã đóng hoặc không lấy được gì thì null. */
export async function captureKeywordBotEvidence(wc: WebContents, input: KeywordBotEvidenceInput): Promise<string | null> {
  try {
    if (wc.isDestroyed() || !evidenceAllowed(`keyword-bot:${input.step}:${input.accountId}:${input.code}`)) return null
    const url = pageUrl(wc)
    const [jpeg, dom] = await Promise.all([within(new PageController(wc).captureJpeg(70, 1280), JPEG_TIMEOUT_MS), readDom(wc).catch(() => null)])
    const domGzip = dom ? await gzipErrorDom(dom) : null
    return saveErrorEvidence({ jpeg, domGzip, domChars: dom?.length ?? null }, {
      source: 'keyword_bot', campaignId: 0, accountId: input.accountId, inputDataId: null, targetRunId: 0,
      stepKey: `keyword-bot:${input.step}`, blockName: input.blockName, url, code: input.code, message: input.message?.slice(0, 500) ?? null
    })
  } catch {
    return null
  }
}
