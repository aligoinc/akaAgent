/**
 * TypeScript declarations cho block JS context.
 * Inject vào Monaco làm extra-lib → user gõ `page.` thấy autocomplete.
 *
 * Phải sync với:
 *   - src/main/v2/runtime/pageController.ts (PageController interface)
 *   - src/main/v2/runtime/blockHelpers.ts (BlockHelpers interface)
 *   - src/main/v2/runtime/blockExecutor.ts (sandbox context)
 */
export const BLOCK_API_DTS = `
declare const input: Record<string, any>;
declare const vars: Record<string, any>;
declare const signal: AbortSignal;

interface PageController {
  // Navigation
  navigate(url: string): Promise<void>;
  /** Mở trang, xong khi DOM dựng xong (không chờ mọi tài nguyên như navigate). Quá timeoutMs (mặc định 30000) thì lỗi. */
  open(url: string, timeoutMs?: number): Promise<void>;
  reload(): Promise<void>;
  goBack(): Promise<void>;
  goForward(): Promise<void>;
  getURL(): string;

  // Element resolution (CSS hoặc XPath với prefix //)
  $(selector: string): Promise<{ xpath: string } | null>;
  $$(selector: string): Promise<{ xpath: string }[]>;
  waitForSelector(selector: string, opts?: { timeout?: number; state?: 'visible' | 'hidden' | 'attached' }): Promise<boolean>;
  waitForNavigation(timeoutMs?: number): Promise<void>;

  // Interaction
  click(selector: string, opts?: { clickCount?: number }): Promise<void>;
  type(selector: string, text: string, opts?: { clearFirst?: boolean }): Promise<void>;
  fill(selector: string, value: string): Promise<void>;
  focus(selector: string): Promise<void>;
  paste(selector: string, value: string, opts?: { mimeType?: 'text/plain' | 'text/html' }): Promise<void>;
  insertText(text: string): Promise<void>;
  hover(selector: string): Promise<void>;
  press(key: string): Promise<void>;
  scroll(opts: { selector?: string; direction: 'up' | 'down' | 'left' | 'right'; amount?: number }): Promise<{ scrollX: number; scrollY: number }>;
  select(selector: string, value: string): Promise<string>;

  // Data
  getText(selector: string): Promise<string>;
  getValue(selector: string): Promise<string>;
  getAttribute(selector: string, name: string): Promise<string | null>;
  screenshot(opts?: { fullPage?: boolean }): Promise<string>;

  // Files (CDP-based)
  uploadFile(selector: string, paths: string[]): Promise<{ fileCount: number }>;
  dropFile(selector: string, paths: string[]): Promise<{ fileCount: number }>;
  dropFileDeep(selector: string, paths: string[]): Promise<{ fileCount: number }>;

  // Generic
  evaluate<T = unknown>(code: string, ...args: unknown[]): Promise<T>;
  apiCall(opts: {
    url: string;
    method?: string;
    headers?: Record<string, string>;
    body?: unknown;
    bodyType?: 'json' | 'form' | 'multipart' | 'binary';
    /** offset / length: chỉ gửi một đoạn tệp. */
    files?: Array<{ field: string; path: string; filename?: string; contentType?: string; offset?: number; length?: number }>;
    /** bodyType 'binary': tệp (hoặc một đoạn tệp) làm thân yêu cầu. */
    file?: { path: string; offset?: number; length?: number; contentType?: string };
    timeout?: number;
  }): Promise<{ status: number; data: unknown; headers: Record<string, string> }>;
  /** Dung lượng / tên / loại của tệp trên máy, không đọc nội dung. */
  fileInfo(path: string): Promise<{ exists: boolean; size: number; name: string; contentType: string }>;
  getCookieHeader(url: string): Promise<string>;
  downloadUrl(url: string, opts?: { timeout?: number }): Promise<{ filePath: string; byteLength: number; contentType: string }>;
}

interface BlockHelpers {
  /** Pause execution. Throws khi signal aborted. */
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
  /** Append a line vào run log (capture cho UI realtime + run history) */
  log(message: string): void;
  /** Random integer trong [min, max] (inclusive) */
  randomBetween(min: number, max: number): number;
  /** Normalize URL FB: bare uid/slug → full https://www.facebook.com/... */
  normalizeFbUrl(raw: string): string;
  /** Trích UID/slug từ profile URL hoặc profile.php?id=X */
  extractUidFromInput(raw: string): string;
  /** Tách content theo \`|\` thành array biến thể (đã trim, bỏ rỗng) */
  splitVariants(content: string | undefined | null): string[];
  /** Cycle 1 biến thể theo index (modulo). Empty array → '' */
  cycleVariant(variants: string[], index: number): string;
  /** Render spintax \`{a|b|c}\` thành một lựa chọn ngẫu nhiên. */
  renderSpin(content: string | undefined | null): string;
  /** Lookup XPath snippet từ auto_elements bằng name. Throws nếu không tìm thấy. */
  element(name: string): Promise<string>;
  /** Concat XPath snippet với placeholder substitution: helpers.elementWith('xx', { n: 3 }) → replace \${n} với 3 */
  elementWith(name: string, vars: Record<string, string | number>): Promise<string>;
  /** Check trang group pending-content bằng page phụ nếu runtime hỗ trợ. */
  checkGroupPendingContent(opts: {
    url: string;
    rawSelector: string;
    linkSelector: string;
    timeoutMs?: number;
  }): Promise<{ ok: boolean; conclusive: boolean; url: string; links: string[]; error?: string }>;
  /** Ghi một dòng vào Tiến trình của chiến dịch (chỉ có ở lượt chạy chiến dịch). */
  campaignProgress?(message: string): Promise<void>;
}

declare const page: PageController;
declare const helpers: BlockHelpers;
`
