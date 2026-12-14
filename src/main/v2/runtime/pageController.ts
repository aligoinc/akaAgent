import { WebContents, type Event } from 'electron'
import { monotonicNow } from '../../../shared/monotonicNow'

export function isNavigationAbortError(err: unknown): boolean {
  const e = err as { code?: string; errno?: number; message?: string } | null
  return (
    e?.code === 'ERR_ABORTED' ||
    e?.errno === -3 ||
    (typeof e?.message === 'string' && e.message.includes('ERR_ABORTED'))
  )
}

export function isNavigationFailedError(err: unknown): boolean {
  const e = err as { code?: string; errno?: number; message?: string } | null
  return (
    e?.code === 'ERR_FAILED' ||
    e?.errno === -2 ||
    (typeof e?.message === 'string' && (
      e.message.includes('ERR_FAILED') ||
      e.message.includes('(-2)')
    ))
  )
}

// JS code injected vào webview để resolve cả CSS selector và XPath với visibility filter.
const SELECTOR_RESOLVER_JS = `
function resolveSelector(selector) {
  if (!selector) return null;
  function isVisible(el) {
    if (!el) return false;
    var s = window.getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') return false;
    return el.offsetWidth > 0 && el.offsetHeight > 0;
  }
  if (selector.startsWith('/') || selector.startsWith('(')) {
    var match = selector.match(/^(.*)\\[(\\d+)\\]$/);
    if (match) {
      var baseSelector = match[1];
      var index = parseInt(match[2], 10) - 1;
      var result = document.evaluate(baseSelector, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
      var visibleEls = [];
      for (var i = 0; i < result.snapshotLength; i++) {
        var n = result.snapshotItem(i);
        if (isVisible(n)) visibleEls.push(n);
      }
      return visibleEls[index] || null;
    }
    var r = document.evaluate(selector, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
    for (var j = 0; j < r.snapshotLength; j++) {
      var node = r.snapshotItem(j);
      if (isVisible(node)) return node;
    }
    return null;
  }
  var els = document.querySelectorAll(selector);
  for (var i = 0; i < els.length; i++) {
    if (isVisible(els[i])) return els[i];
  }
  return null;
}
function resolveAllSelector(selector) {
  if (!selector) return [];
  if (selector.startsWith('/') || selector.startsWith('(')) {
    var r = document.evaluate(selector, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
    var arr = [];
    for (var i = 0; i < r.snapshotLength; i++) arr.push(r.snapshotItem(i));
    return arr;
  }
  return Array.from(document.querySelectorAll(selector));
}
// Ô chọn tệp: trang thật hay ẩn ô (display:none / opacity 0) rồi mở bằng nút khác, nên nhận cả ô ẩn khi bộ chọn trúng thẳng input[type=file].
function resolveFileInput(selector) {
  var el = resolveSelector(selector);
  if (el) return el;
  var all = resolveAllSelector(selector);
  for (var i = 0; i < all.length; i++) {
    if (all[i] && all[i].tagName === 'INPUT' && all[i].type === 'file') return all[i];
  }
  return null;
}
`

const safeJS = (v: string) => JSON.stringify(v)

export interface ScrollOpts {
  selector?: string
  direction: 'up' | 'down' | 'left' | 'right'
  amount?: number
}

export interface WaitForSelectorOpts {
  timeout?: number
  state?: 'visible' | 'hidden' | 'attached'
}

export type ApiCallBodyType = 'json' | 'form' | 'multipart'

export interface ApiCallFilePart {
  field: string
  path: string
  filename?: string
  contentType?: string
}

export interface ApiCallOpts {
  url: string
  method?: string
  headers?: Record<string, string>
  body?: unknown
  bodyType?: ApiCallBodyType
  files?: ApiCallFilePart[]
  timeout?: number
}

export interface ApiCallResult {
  status: number
  data: unknown
  headers: Record<string, string>
}

/**
 * PageController v2 — wrapper trên WebContents.executeJavaScript exposing
 * Playwright-style API cho block JS dùng trong sandbox.
 *
 * Chia sẻ session với <webview> đã embed cho 1 account FB → giữ login.
 *
 * Khác với engine cũ (executeAction switch theo enum), pageController có
 * method tường minh per primitive — đọc trong block dễ hơn, intellisense tốt.
 */
export interface PageControllerOptions {
  /**
   * Chạy script ngay trên khung chính (WebFrameMain.executeJavaScript) thay cho webContents.executeJavaScript: bản của webContents đợi trang
   * hết "đang tải" mới chạy, trang có tài nguyên tải chậm / treo (quảng cáo của nhatot treo 30 giây, thử 21/11/2026) thì mỗi lần đọc trang chờ
   * theo. Chỉ cửa sổ chạy ngầm của tài khoản Website bật (block web tự chờ trang sẵn sàng); Facebook / Zalo giữ cách cũ.
   */
  immediateScripts?: boolean
}

export class PageController {
  private wc: WebContents
  private readonly immediateScripts: boolean

  constructor(wc: WebContents, options: PageControllerOptions = {}) {
    this.wc = wc
    this.immediateScripts = options.immediateScripts === true
  }

  private runScript(code: string): Promise<any> {
    if (this.immediateScripts) {
      const frame = this.wc.mainFrame
      if (!frame) return Promise.reject(new Error('Browser page is not connected'))
      return frame.executeJavaScript(code, true)
    }
    return this.wc.executeJavaScript(code, true)
  }

  isConnected(): boolean {
    try {
      return !this.wc.isDestroyed()
    } catch {
      return false
    }
  }

  getURL(): string {
    return this.isConnected() ? this.wc.getURL() : ''
  }

  /** Wrap JS với SELECTOR_RESOLVER + try-catch trả lỗi vào main */
  private async exec<T = unknown>(code: string): Promise<T> {
    const wrapped = `
      (function() {
        try {
          ${SELECTOR_RESOLVER_JS}
          ${code}
        } catch (e) {
          return { __error: true, message: e.message || String(e) };
        }
      })()
    `
    const result: any = await this.runScript(wrapped)
    if (result && typeof result === 'object' && result.__error) {
      throw new Error(result.message)
    }
    return result as T
  }

  // =========== NAVIGATION ===========
  async navigate(url: string): Promise<void> {
    let preventedUnload = false
    const onWillPreventUnload = (event: Event) => {
      preventedUnload = true
      event.preventDefault()
    }
    this.wc.on('will-prevent-unload', onWillPreventUnload)
    try {
      await this.wc.loadURL(url)
    } catch (err) {
      // Electron reports ERR_ABORTED when a navigation is superseded by another
      // main-frame navigation. Facebook does this often with redirects/SPAs, and
      // the following workflow steps will still validate the actual page state.
      if (isNavigationAbortError(err)) return
      if (preventedUnload && isNavigationFailedError(err)) {
        try {
          await this.wc.loadURL(url)
          return
        } catch (retryErr) {
          if (isNavigationAbortError(retryErr)) return
          throw retryErr
        }
      }
      throw err
    } finally {
      this.wc.removeListener('will-prevent-unload', onWillPreventUnload)
    }
  }

  /**
   * Mở trang, xong khi trang mới dựng xong DOM (dom-ready), không chờ mọi tài nguyên như navigate: trang có tài nguyên tải mãi (nhatot, thử
   * 21/11/2026: trang danh sách mất 31 giây, trang tin không bao giờ xong) làm navigate treo. Lỗi mở trang (mất mạng…) ném câu như loadURL;
   * quá timeoutMs thì ném lỗi. Dữ liệu dựng sau dom-ready thì block tự chờ phần tử.
   * Trang đang mở có hộp "Rời trang?" (beforeunload: Cafeland khi form đăng tin điền dở, thử thật 09/12/2026) thì bỏ qua hộp như navigate: lượt
   * mở đầu báo ERR_FAILED (-2), mở lại một lần (sau một nhịp, không gọi loadURL ngay trong lúc lượt trước vừa hỏng).
   */
  async open(url: string, timeoutMs = 30000): Promise<void> {
    if (!this.isConnected()) throw new Error('Browser page is not connected')
    const wc = this.wc
    await new Promise<void>((resolve, reject) => {
      let done = false
      let preventedUnload = false
      let retried = false
      const finish = (error?: Error): void => {
        if (done) return
        done = true
        clearTimeout(timer)
        wc.removeListener('dom-ready', onDomReady)
        wc.removeListener('did-fail-load', onFail)
        wc.removeListener('will-prevent-unload', onWillPreventUnload)
        wc.removeListener('destroyed', onDestroyed)
        if (error) reject(error)
        else resolve()
      }
      const load = (): void => {
        wc.loadURL(url).catch(error => {
          if (isNavigationAbortError(error)) return
          // Lượt bị hộp "Rời trang?" chặn: onFail đã hẹn mở lại.
          if (retried && isNavigationFailedError(error)) return
          finish(error instanceof Error ? error : new Error(String(error)))
        })
      }
      const onWillPreventUnload = (event: Event): void => {
        preventedUnload = true
        event.preventDefault()
      }
      const onDomReady = (): void => finish()
      const onFail = (_event: unknown, code: number, description: string, validatedUrl: string, isMainFrame: boolean): void => {
        if (!isMainFrame || code === -3) return
        if (code === -2 && preventedUnload && !retried) {
          retried = true
          setTimeout(() => { if (!done) load() }, 0)
          return
        }
        finish(new Error(`${description} (${code}) loading '${validatedUrl}'`))
      }
      const onDestroyed = (): void => finish(new Error('Browser page is not connected'))
      const timer = setTimeout(() => finish(new Error(`Mở trang quá ${Math.round(timeoutMs / 1000)} giây: ${url}`)), timeoutMs)
      wc.on('dom-ready', onDomReady)
      wc.on('did-fail-load', onFail)
      wc.on('will-prevent-unload', onWillPreventUnload)
      wc.once('destroyed', onDestroyed)
      load()
    })
  }

  async reload(): Promise<void> {
    this.wc.reload()
    await this.waitForNavigation(30000)
  }

  async goBack(): Promise<void> {
    this.wc.goBack()
    await this.waitForNavigation(30000)
  }

  async goForward(): Promise<void> {
    this.wc.goForward()
    await this.waitForNavigation(30000)
  }

  // =========== WAITING ===========
  async waitForNavigation(timeoutMs = 30000): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup()
        reject(new Error(`waitForNavigation timeout sau ${timeoutMs}ms`))
      }, timeoutMs)
      const onDone = () => {
        cleanup()
        resolve()
      }
      const cleanup = () => {
        clearTimeout(timer)
        this.wc.removeListener('did-finish-load', onDone)
        this.wc.removeListener('did-stop-loading', onDone)
      }
      this.wc.once('did-finish-load', onDone)
      this.wc.once('did-stop-loading', onDone)
    })
  }

  async waitForSelector(selector: string, opts: WaitForSelectorOpts = {}): Promise<boolean> {
    const timeout = opts.timeout ?? 30000
    const state = opts.state ?? 'visible'
    // Đồng hồ đơn điệu: giờ máy bị kéo lùi không làm vòng chờ này kéo dài vô hạn.
    const startTime = monotonicNow()
    const interval = 200
    let polls = 0
    while (monotonicNow() - startTime < timeout) {
      const found = await this.exec<boolean>(`
        var el = resolveSelector(${safeJS(selector)});
        ${state === 'attached'
          ? 'return !!el;'
          : state === 'hidden'
            ? 'return !el;'
            : 'return !!el;' /* resolveSelector đã filter visible */}
      `).catch(() => false)
      if (found) return true
      polls++
      if (state !== 'hidden' && this.shouldLazyLoadFacebookCommentBox(selector) && polls % 3 === 0) {
        await this.exec(`
          window.scrollBy(0, Math.max(600, Math.floor((window.innerHeight || 800) * 0.85)));
          return true;
        `).catch(() => false)
        await new Promise(r => setTimeout(r, 500))
        continue
      }
      await new Promise(r => setTimeout(r, interval))
    }
    throw new Error(`waitForSelector timeout: ${selector}`)
  }

  private shouldLazyLoadFacebookCommentBox(selector: string): boolean {
    const normalized = selector.toLowerCase()
    const hasTextboxRole =
      normalized.includes("role='textbox'") ||
      normalized.includes('role="textbox"')
    const hasCommentLabel =
      normalized.includes('bình luận') ||
      normalized.includes('comment') ||
      normalized.includes('trả lời')
    return (
      normalized.includes('write a comment') ||
      normalized.includes('viết bình luận') ||
      normalized.includes('viáº¿t bã¬nh luáº­n') ||
      (hasTextboxRole && hasCommentLabel)
    )
  }

  // =========== ELEMENT QUERY ===========
  async $(selector: string): Promise<{ xpath: string } | null> {
    const found = await this.exec<boolean>(`
      var el = resolveSelector(${safeJS(selector)});
      return !!el;
    `).catch(() => false)
    return found ? { xpath: selector } : null
  }

  async $$(selector: string): Promise<{ xpath: string }[]> {
    const count = await this.exec<number>(`
      var arr = resolveAllSelector(${safeJS(selector)});
      return arr.length;
    `).catch(() => 0)
    const out: { xpath: string }[] = []
    for (let i = 1; i <= count; i++) {
      out.push({ xpath: `(${selector})[${i}]` })
    }
    return out
  }

  // =========== INTERACTION ===========
  async click(selector: string, opts: { clickCount?: number } = {}): Promise<void> {
    const clickCount = opts.clickCount ?? 1
    await this.waitForSelector(selector, { timeout: 15000 })
    await this.exec(`
      var el = resolveSelector(${safeJS(selector)});
      if (!el) throw new Error("Element not found: " + ${safeJS(selector)});
      el.scrollIntoView({ block: "center", inline: "center" });
      var rect = el.getBoundingClientRect();
      var cx = rect.left + rect.width / 2;
      var cy = rect.top + rect.height / 2;
      var evtInit = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy };
      for (var i = 0; i < ${Number(clickCount)}; i++) {
        el.dispatchEvent(new PointerEvent("pointerdown", Object.assign({}, evtInit, { pointerId: 1, pointerType: "mouse" })));
        el.dispatchEvent(new MouseEvent("mousedown", evtInit));
        el.dispatchEvent(new PointerEvent("pointerup", Object.assign({}, evtInit, { pointerId: 1, pointerType: "mouse" })));
        el.dispatchEvent(new MouseEvent("mouseup", evtInit));
        el.click();
      }
      return true;
    `)
  }

  async type(selector: string, text: string, opts: { clearFirst?: boolean } = {}): Promise<void> {
    const clearFirst = !!opts.clearFirst
    await this.waitForSelector(selector, { timeout: 15000 })
    const targetKind = await this.exec<'textInput' | 'contentEditable'>(`
      var el = resolveSelector(${safeJS(selector)});
      if (!el) throw new Error("Element not found: " + ${safeJS(selector)});
      el.scrollIntoView({ block: "center", inline: "center" });
      el.focus();
      var tag = String(el.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        if (${clearFirst}) {
          if (typeof el.select === 'function') el.select();
          else if (typeof el.setSelectionRange === 'function') el.setSelectionRange(0, String(el.value || '').length);
        } else if (typeof el.setSelectionRange === 'function') {
          var len = String(el.value || '').length;
          el.setSelectionRange(len, len);
        }
        return 'textInput';
      }
      if (!el.isContentEditable) el.click();
      return 'contentEditable';
    `)
    await new Promise(r => setTimeout(r, 500))
    if (targetKind === 'textInput') {
      if (text.length > 0) {
        await this.wc.insertText(text)
      } else if (clearFirst) {
        await this.exec(`
          var el = resolveSelector(${safeJS(selector)});
          if (el) {
            el.value = '';
            el.dispatchEvent(new Event("input", { bubbles: true }));
            el.dispatchEvent(new Event("change", { bubbles: true }));
          }
          return true;
        `)
      }
      return
    }
    await this.exec(`
      var el = resolveSelector(${safeJS(selector)});
      var target = null;
      if (el && el.isContentEditable) target = el;
      else if (el) {
        target = el.querySelector('[contenteditable="true"]');
        if (!target && el.parentElement) target = el.parentElement.querySelector('[contenteditable="true"]');
      }
      if (!target && document.activeElement && document.activeElement.isContentEditable) {
        target = document.activeElement;
      }
      if (!target) {
        var all = document.querySelectorAll('[contenteditable="true"]');
        if (all.length > 0) target = all[all.length - 1];
      }
      if (target && target.isContentEditable) {
        target.focus();
        if (${clearFirst}) {
          var range = document.createRange();
          range.selectNodeContents(target);
          var sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
          document.execCommand('delete', false);
        } else {
          var range = document.createRange();
          range.selectNodeContents(target);
          range.collapse(false);
          var sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
        }
        var lines = String(${safeJS(text)}).split('\\n');
        for (var i = 0; i < lines.length; i++) {
          if (i > 0) document.execCommand('insertParagraph', false, null);
          if (lines[i].length > 0) document.execCommand('insertText', false, lines[i]);
        }
        return true;
      } else if (target) {
        ${clearFirst ? 'target.value = "";' : ''}
        target.value = ${clearFirst ? '' : '(target.value || "") + '}${safeJS(text)};
        target.dispatchEvent(new Event("input", { bubbles: true }));
        target.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
      } else {
        throw new Error("Cannot find editable element for typing");
      }
    `)
  }

  /** Focus đúng element đã resolve, không click hoặc dùng toạ độ viewport. */
  async focus(selector: string): Promise<void> {
    await this.waitForSelector(selector, { timeout: 15000 })
    await this.exec(`
      var el = resolveSelector(${safeJS(selector)});
      if (!el) throw new Error("Element not found: " + ${safeJS(selector)});
      if (typeof el.focus !== "function") throw new Error("Element cannot be focused: " + ${safeJS(selector)});
      el.focus();
      return true;
    `)
  }

  /**
   * Dispatch paste event lên đúng element, tương đương C# DispatchPaste.
   * Với HTML có nội dung, poll ngắn để chắc chắn editor đã nhận paste.
   * Không fallback chèn text/html thô nếu Facebook từ chối rich paste.
   */
  async paste(
    selector: string,
    value: string,
    opts: { mimeType?: 'text/plain' | 'text/html' } = {}
  ): Promise<void> {
    const mimeType = opts.mimeType ?? 'text/plain'
    if (mimeType !== 'text/plain' && mimeType !== 'text/html') {
      throw new Error(`Unsupported paste MIME type: ${String(mimeType)}`)
    }
    await this.waitForSelector(selector, { timeout: 15000 })
    const result = await this.exec<{ accepted: boolean; error?: string }>(`
      var el = resolveSelector(${safeJS(selector)});
      if (!el) throw new Error("Element not found: " + ${safeJS(selector)});
      var mimeType = ${safeJS(mimeType)};
      var value = String(${safeJS(value)});
      if (mimeType === "text/html" && !el.isContentEditable) {
        throw new Error("HTML paste requires a contenteditable element");
      }
      var shouldVerify = false;
      if (mimeType === "text/html") {
        var probe = document.createElement("template");
        probe.innerHTML = value;
        shouldVerify = String(probe.content.textContent || "").replace(/\\s+/g, "").length > 0;
      }
      var beforeHtml = shouldVerify ? String(el.innerHTML || "") : "";
      var beforeText = shouldVerify ? String(el.innerText || el.textContent || "") : "";
      var dataTransfer = new DataTransfer();
      var mutationObserved = false;
      var observer = null;
      if (shouldVerify) {
        observer = new MutationObserver(function() { mutationObserved = true; });
        observer.observe(el, { childList: true, characterData: true, subtree: true });
      }
      return (async function() {
        try {
          dataTransfer.setData(mimeType, value);
          var pasteEvent = new ClipboardEvent("paste", {
            clipboardData: dataTransfer,
            bubbles: true,
            cancelable: true,
            view: window
          });
          el.dispatchEvent(pasteEvent);
          dataTransfer.clearData();
          if (!shouldVerify) return { accepted: true };

          var deadline = performance.now() + 750;
          while (performance.now() <= deadline) {
            var htmlChanged = String(el.innerHTML || "") !== beforeHtml;
            var textChanged = String(el.innerText || el.textContent || "") !== beforeText;
            if (htmlChanged || textChanged || mutationObserved) return { accepted: true };
            await new Promise(function(resolve) { setTimeout(resolve, 25); });
          }
          return { accepted: false };
        } catch (e) {
          try { dataTransfer.clearData(); } catch (_) {}
          return { accepted: false, error: e && e.message ? String(e.message) : String(e) };
        } finally {
          if (observer) observer.disconnect();
        }
      })();
    `)
    if (!result?.accepted) {
      throw new Error(result?.error || 'Facebook không nhận nội dung HTML đã paste')
    }
  }

  /** Native text insertion vào element hiện đang focus. */
  async insertText(text: string): Promise<void> {
    if (!this.isConnected()) throw new Error('Browser page is not connected')
    await this.wc.insertText(text)
  }

  /**
   * setValue equivalent — paste-based, hỗ trợ Lexical (FB rich text).
   * Mạnh hơn type() khi cần chắc chắn nội dung được set, có thể vượt qua các
   * Lexical handler không trigger qua execCommand.
   */
  async fill(selector: string, value: string): Promise<void> {
    await this.waitForSelector(selector, { timeout: 15000 })
    await this.exec(`
      var el = resolveSelector(${safeJS(selector)});
      if (!el) throw new Error("Element not found: " + ${safeJS(selector)});
      var text = ${safeJS(value)};
      el.focus();
      if (el.isContentEditable) {
        var range = document.createRange();
        range.selectNodeContents(el);
        var sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        document.execCommand('delete', false);
        var dt = new DataTransfer();
        dt.setData('text/plain', String(text));
        var pasteEvent = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
        var handled = !el.dispatchEvent(pasteEvent);
        if (!handled) {
          var lines = String(text).split('\\n');
          for (var i = 0; i < lines.length; i++) {
            if (i > 0) document.execCommand('insertParagraph', false, null) || document.execCommand('insertLineBreak', false, null);
            if (lines[i].length > 0) document.execCommand('insertText', false, lines[i]);
          }
        }
      } else {
        el.value = text;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      }
      return true;
    `)
  }

  async hover(selector: string): Promise<void> {
    await this.waitForSelector(selector, { timeout: 10000 })
    // FB pattern: focusin trước (lazy href loader), rồi pointer/mouse cho generic hover
    await this.exec(`
      var el = resolveSelector(${safeJS(selector)});
      if (!el) throw new Error("Element not found: " + ${safeJS(selector)});
      el.scrollIntoView({ block: "center", inline: "center" });
      var init = { bubbles: true, cancelable: true, view: window };
      el.dispatchEvent(new FocusEvent("focusin", init));
      try { if (typeof el.focus === "function") el.focus(); } catch (e) {}
      var pInit = Object.assign({}, init, { pointerId: 1, pointerType: "mouse", isPrimary: true });
      try { el.dispatchEvent(new PointerEvent("pointerover", pInit)); } catch (e) {}
      try { el.dispatchEvent(new PointerEvent("pointerenter", pInit)); } catch (e) {}
      try { el.dispatchEvent(new PointerEvent("pointermove", pInit)); } catch (e) {}
      el.dispatchEvent(new MouseEvent("mouseover", init));
      el.dispatchEvent(new MouseEvent("mouseenter", init));
      el.dispatchEvent(new MouseEvent("mousemove", init));
      return true;
    `)
  }

  async press(key: string): Promise<void> {
    await this.exec(`
      var keyMap = {
        "Enter": { key: "Enter", code: "Enter", keyCode: 13 },
        "Tab": { key: "Tab", code: "Tab", keyCode: 9 },
        "Escape": { key: "Escape", code: "Escape", keyCode: 27 },
        "Backspace": { key: "Backspace", code: "Backspace", keyCode: 8 },
        "Delete": { key: "Delete", code: "Delete", keyCode: 46 },
        "ArrowUp": { key: "ArrowUp", code: "ArrowUp", keyCode: 38 },
        "ArrowDown": { key: "ArrowDown", code: "ArrowDown", keyCode: 40 },
        "ArrowLeft": { key: "ArrowLeft", code: "ArrowLeft", keyCode: 37 },
        "ArrowRight": { key: "ArrowRight", code: "ArrowRight", keyCode: 39 },
        "Space": { key: " ", code: "Space", keyCode: 32 }
      };
      var keyInfo = keyMap[${safeJS(key)}] || { key: ${safeJS(key)}, code: ${safeJS(key)}, keyCode: 0 };
      var target = document.activeElement || document.body;
      target.dispatchEvent(new KeyboardEvent("keydown", Object.assign({}, keyInfo, { bubbles: true })));
      target.dispatchEvent(new KeyboardEvent("keypress", Object.assign({}, keyInfo, { bubbles: true })));
      target.dispatchEvent(new KeyboardEvent("keyup", Object.assign({}, keyInfo, { bubbles: true })));
      return true;
    `)
  }

  /**
   * Phím thật (`webContents.sendInputEvent`) vào phần tử đang có tiêu điểm; `press` chỉ phát sự kiện giả lập trong trang.
   * Gọi `focus()` phần tử trước (cửa sổ ẩn không tự đặt con trỏ). Chỉ các phím điều khiển hay dùng.
   */
  async sendKey(key: 'Enter' | 'Tab' | 'Escape' | 'Backspace' | 'SelectAll', opts: { shift?: boolean } = {}): Promise<void> {
    if (!this.isConnected()) throw new Error('Browser page is not connected')
    if (key === 'SelectAll') {
      // Chọn hết chữ trong ô đang có tiêu điểm (Cmd+A trên Mac, Ctrl+A nơi khác).
      const select: Array<'meta' | 'control'> = [process.platform === 'darwin' ? 'meta' : 'control']
      this.wc.sendInputEvent({ type: 'keyDown', keyCode: 'A', modifiers: select })
      this.wc.sendInputEvent({ type: 'keyUp', keyCode: 'A', modifiers: select })
      return
    }
    const keyCode = key === 'Enter' ? 'Return' : key
    const modifiers: Array<'shift'> = opts.shift ? ['shift'] : []
    this.wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers })
    if (key === 'Enter') this.wc.sendInputEvent({ type: 'char', keyCode: '\r', modifiers })
    this.wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers })
  }

  async scroll(opts: ScrollOpts): Promise<{ scrollX: number; scrollY: number }> {
    const { selector, direction, amount = 500 } = opts
    if (selector) await this.waitForSelector(selector, { timeout: 10000 }).catch(() => false)
    return await this.exec(`
      var amounts = { "down": [0, ${Number(amount)}], "up": [0, ${-Number(amount)}], "right": [${Number(amount)}, 0], "left": [${-Number(amount)}, 0] };
      var pair = amounts[${safeJS(direction)}] || [0, ${Number(amount)}];
      ${selector
        ? `var el = resolveSelector(${safeJS(selector)}); if (el) el.scrollBy(pair[0], pair[1]);`
        : `window.scrollBy(pair[0], pair[1]);`}
      return { scrollX: window.scrollX, scrollY: window.scrollY };
    `)
  }

  async select(selector: string, value: string): Promise<string> {
    await this.waitForSelector(selector, { timeout: 15000 })
    return await this.exec(`
      var el = resolveSelector(${safeJS(selector)});
      if (!el) throw new Error("Element not found: " + ${safeJS(selector)});
      el.value = ${safeJS(value)};
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return el.value;
    `)
  }

  // =========== DATA ===========
  async getText(selector: string): Promise<string> {
    await this.waitForSelector(selector, { timeout: 10000 })
    const text = await this.exec<string>(`
      var el = resolveSelector(${safeJS(selector)});
      if (!el) return "";
      return (typeof el.innerText === 'string' && el.innerText.length > 0) ? el.innerText : (el.textContent || "");
    `)
    return text || ''
  }

  async getValue(selector: string): Promise<string> {
    await this.waitForSelector(selector, { timeout: 10000 })
    const value = await this.exec<string>(`
      var el = resolveSelector(${safeJS(selector)});
      return el ? (el.value || "") : "";
    `)
    return value || ''
  }

  async getAttribute(selector: string, attribute: string): Promise<string | null> {
    await this.waitForSelector(selector, { timeout: 10000 })
    const v = await this.exec<string | null>(`
      var el = resolveSelector(${safeJS(selector)});
      return el ? (el.getAttribute(${safeJS(attribute)})) : null;
    `)
    return v
  }

  async screenshot(opts: { fullPage?: boolean } = {}): Promise<string> {
    void opts
    const image = await this.wc.capturePage()
    return image.toPNG().toString('base64')
  }

  /** Ảnh JPEG của trang (engine v2: ảnh lỗi), thu nhỏ về rộng tối đa maxWidth. Không ghi vào vết thao tác. */
  async captureJpeg(quality = 70, maxWidth = 1280): Promise<Buffer> {
    let image = await this.wc.capturePage()
    const { width } = image.getSize()
    if (width > maxWidth) image = image.resize({ width: maxWidth })
    return image.toJPEG(quality)
  }

  // =========== GENERIC EVAL ===========
  async evaluate<T = unknown>(code: string, ...args: unknown[]): Promise<T> {
    const argsJSON = JSON.stringify(args)
    const wrapped = `
      (async function() {
        var __args = ${argsJSON};
        ${code}
      })()
    `
    return await this.runScript(wrapped)
  }

  // =========== NETWORK ===========
  async apiCall(opts: ApiCallOpts): Promise<ApiCallResult> {
    const method = (opts.method ?? 'GET').toUpperCase()
    const bodyType = opts.bodyType ?? 'json'
    const headers: Record<string, string> = { ...(opts.headers ?? {}) }
    const fetchOptions: RequestInit = { method, headers }
    if (!['GET', 'HEAD'].includes(method)) {
      if (bodyType === 'multipart') {
        fetchOptions.body = await this.buildMultipartFormData(opts.body, opts.files ?? []) as any
        this.removeHeader(headers, 'Content-Type')
      } else if (opts.body !== undefined) {
        if (bodyType === 'form') {
          if (!this.hasHeader(headers, 'Content-Type')) {
            headers['Content-Type'] = 'application/x-www-form-urlencoded'
          }
          fetchOptions.body = this.buildUrlEncodedBody(opts.body)
        } else {
          if (!this.hasHeader(headers, 'Content-Type')) {
            headers['Content-Type'] = 'application/json'
          }
          fetchOptions.body = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body)
        }
      }
    }
    const timeout = opts.timeout ?? 30000
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeout)
    fetchOptions.signal = controller.signal
    try {
      const response = await fetch(opts.url, fetchOptions)
      clearTimeout(timer)
      let data: unknown
      const contentType = response.headers.get('content-type') || ''
      if (contentType.includes('application/json')) data = await response.json()
      else data = await response.text()
      const respHeaders: Record<string, string> = {}
      response.headers.forEach((v, k) => { respHeaders[k] = v })
      return { status: response.status, data, headers: respHeaders }
    } catch (err: any) {
      clearTimeout(timer)
      throw new Error(`apiCall failed: ${err.message}`)
    }
  }

  private hasHeader(headers: Record<string, string>, name: string): boolean {
    const needle = name.toLowerCase()
    return Object.keys(headers).some(key => key.toLowerCase() === needle)
  }

  private removeHeader(headers: Record<string, string>, name: string): void {
    const needle = name.toLowerCase()
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === needle) delete headers[key]
    }
  }

  private buildUrlEncodedBody(body: unknown): string {
    if (typeof body === 'string') return body
    if (body instanceof URLSearchParams) return body.toString()
    const form = new URLSearchParams()
    if (body && typeof body === 'object') {
      for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
        this.appendFormValue(form, key, value)
      }
    }
    return form.toString()
  }

  private async buildMultipartFormData(body: unknown, files: ApiCallFilePart[]): Promise<FormData> {
    const form = new FormData()
    if (typeof body === 'string') {
      const params = new URLSearchParams(body)
      params.forEach((value, key) => form.append(key, value))
    } else if (body instanceof URLSearchParams) {
      body.forEach((value, key) => form.append(key, value))
    } else if (body && typeof body === 'object') {
      for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
        this.appendFormValue(form, key, value)
      }
    }

    const { readFileSync, existsSync } = await import('fs')
    const { basename, extname } = await import('path')
    for (const file of files) {
      if (!file?.field || !file.path) continue
      if (!existsSync(file.path)) throw new Error(`apiCall multipart: file not found: ${file.path}`)
      const buffer = readFileSync(file.path)
      const bytes = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)
      const contentType = file.contentType || this.guessContentType(extname(file.path))
      const blob = new Blob([bytes], { type: contentType })
      form.append(file.field, blob, file.filename || basename(file.path))
    }
    return form
  }

  private appendFormValue(form: FormData | URLSearchParams, key: string, value: unknown): void {
    if (value === undefined || value === null) return
    if (Array.isArray(value)) {
      for (const item of value) this.appendFormValue(form, key, item)
      return
    }
    const text = typeof value === 'object' ? JSON.stringify(value) : String(value)
    form.append(key, text)
  }

  private guessContentType(ext: string): string {
    switch (ext.toLowerCase().replace(/^\./, '')) {
      case 'jpg':
      case 'jpeg':
        return 'image/jpeg'
      case 'png':
        return 'image/png'
      case 'gif':
        return 'image/gif'
      case 'webp':
        return 'image/webp'
      default:
        return 'application/octet-stream'
    }
  }

  async getCookieHeader(url: string): Promise<string> {
    try {
      const cookies = await this.wc.session.cookies.get({ url })
      return cookies
        .filter(cookie => cookie.name && cookie.value !== undefined)
        .map(cookie => `${cookie.name}=${cookie.value}`)
        .join('; ')
    } catch {
      return ''
    }
  }

  /** Tải URL về file local. Lấy cookie từ webview session để bypass FB block. */
  async downloadUrl(url: string, opts: { timeout?: number } = {}): Promise<{ filePath: string; byteLength: number; contentType: string }> {
    if (!url) throw new Error('downloadUrl: thiếu url')
    const timeout = opts.timeout ?? 30000

    let cookieHeader = ''
    try {
      const cookies = await this.wc.session.cookies.get({ url })
      cookieHeader = cookies.map(c => `${c.name}=${c.value}`).join('; ')
    } catch {}

    const currentPageUrl = (() => {
      try { return this.wc.getURL() || 'https://www.facebook.com/' } catch { return 'https://www.facebook.com/' }
    })()

    const headers: Record<string, string> = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
      'Referer': currentPageUrl,
      'Accept': 'image/webp,image/apng,image/*,*/*;q=0.8'
    }
    if (cookieHeader) headers['Cookie'] = cookieHeader

    const response = await fetch(url, { method: 'GET', headers, redirect: 'follow', signal: AbortSignal.timeout(timeout) })
    if (!response.ok) throw new Error(`downloadUrl: HTTP ${response.status}`)
    const contentType = response.headers.get('content-type') || 'application/octet-stream'
    const buf = Buffer.from(await response.arrayBuffer())

    const { writeFileSync } = await import('fs')
    const { join: pathJoin, extname: pathExtname } = await import('path')
    const { tmpdir } = await import('os')

    const extFromUrl = pathExtname(new URL(url).pathname).replace('.', '').toLowerCase()
    const extFromType = contentType.split(';')[0].split('/').pop() || ''
    const ext = extFromUrl || extFromType || 'bin'
    const filePath = pathJoin(tmpdir(), `dl-${Date.now()}-${Math.floor(Math.random() * 1e6)}.${ext}`)
    writeFileSync(filePath, buf)
    return { filePath, byteLength: buf.length, contentType }
  }

  // =========== FILE UPLOAD (CDP) ===========
  async uploadFile(selector: string, filePaths: string[]): Promise<{ fileCount: number }> {
    if (!filePaths || filePaths.length === 0) return { fileCount: 0 }
    const resolved = await this.resolveFilePaths(filePaths)
    // Chờ phần tử hiện như trước, hoặc ô chọn tệp ẩn mà bộ chọn trúng thẳng (đăng tin BĐS: các trang đều ẩn ô chọn ảnh).
    const startedAt = monotonicNow()
    for (;;) {
      const found = await this.exec<boolean>(`return !!resolveFileInput(${safeJS(selector)});`).catch(() => false)
      if (found) break
      if (monotonicNow() - startedAt >= 15000) throw new Error(`waitForSelector timeout: ${selector}`)
      await new Promise(r => setTimeout(r, 200))
    }

    const uniqueId = `__upload_${Date.now()}_${Math.random().toString(36).slice(2)}`
    await this.exec(`
      var el = resolveFileInput(${safeJS(selector)});
      if (!el) throw new Error("File input not found: " + ${safeJS(selector)});
      if (el.tagName !== 'INPUT' || el.type !== 'file') {
        var fi = el.querySelector('input[type="file"]');
        if (!fi) {
          var p = el.closest('form') || el.parentElement || document.body;
          fi = p.querySelector('input[type="file"]');
        }
        if (fi) el = fi;
      }
      el.setAttribute('data-upload-id', ${safeJS(uniqueId)});
      return true;
    `)

    try { this.wc.debugger.attach('1.3') } catch {}
    try {
      const { root } = await this.wc.debugger.sendCommand('DOM.getDocument', {})
      const { nodeId } = await this.wc.debugger.sendCommand('DOM.querySelector', {
        nodeId: root.nodeId,
        selector: `[data-upload-id="${uniqueId}"]`
      })
      if (!nodeId) throw new Error('Cannot locate file input via CDP')
      await this.wc.debugger.sendCommand('DOM.setFileInputFiles', { nodeId, files: resolved })
      await this.exec(`
        var el = document.querySelector('[data-upload-id="${uniqueId}"]');
        if (el) {
          el.removeAttribute('data-upload-id');
          el.dispatchEvent(new Event('change', { bubbles: true }));
          el.dispatchEvent(new Event('input', { bubbles: true }));
        }
      `)
      return { fileCount: resolved.length }
    } finally {
      try { this.wc.debugger.detach() } catch {}
    }
  }

  /**
   * Bấm thật (chuột qua CDP, có "thao tác người dùng") vào phần tử mở hộp chọn tệp, chặn hộp của hệ thống rồi đưa tệp vào.
   * Dùng khi trang chỉ mở hộp chọn tệp với cú bấm thật và không để sẵn ô chọn tệp trong DOM (nút gửi ảnh trong tin nhắn TikTok, đo 14/12/2026).
   */
  async chooseFiles(selector: string, filePaths: string[], opts: { timeoutMs?: number } = {}): Promise<{ fileCount: number }> {
    if (!filePaths || filePaths.length === 0) return { fileCount: 0 }
    const resolved = await this.resolveFilePaths(filePaths)
    await this.waitForSelector(selector, { timeout: 15000 })
    const point = await this.exec<{ x: number; y: number } | null>(`
      var el = resolveSelector(${safeJS(selector)});
      if (!el) return null;
      el.scrollIntoView({ block: "center", inline: "center" });
      var rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    `)
    if (!point) throw new Error(`Element not found: ${selector}`)
    const dbg = this.wc.debugger
    let attachedHere = false
    if (!dbg.isAttached()) {
      dbg.attach('1.3')
      attachedHere = true
    }
    let onMessage: ((event: Electron.Event, method: string, params: any) => void) | null = null
    let timer: ReturnType<typeof setTimeout> | null = null
    try {
      await dbg.sendCommand('Page.enable')
      await dbg.sendCommand('Page.setInterceptFileChooserDialog', { enabled: true })
      const opened = new Promise<{ backendNodeId: number; mode: string }>((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('Không mở được hộp chọn tệp')), opts.timeoutMs ?? 8000)
        onMessage = (_event, method, params) => { if (method === 'Page.fileChooserOpened') resolve(params) }
        dbg.on('message', onMessage)
      })
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased'] as const) {
        await dbg.sendCommand('Input.dispatchMouseEvent', { type, x: point.x, y: point.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 })
      }
      const chooser = await opened
      const files = chooser.mode === 'selectSingle' ? resolved.slice(0, 1) : resolved
      await dbg.sendCommand('DOM.setFileInputFiles', { files, backendNodeId: chooser.backendNodeId })
      return { fileCount: files.length }
    } finally {
      if (timer) clearTimeout(timer)
      if (onMessage) dbg.removeListener('message', onMessage)
      await dbg.sendCommand('Page.setInterceptFileChooserDialog', { enabled: false }).catch(() => undefined)
      if (attachedHere) {
        try { dbg.detach() } catch { /* đã gỡ */ }
      }
    }
  }

  /** Drag-and-drop file vào một editor target — dùng cho FB composer/messenger */
  async dropFile(selector: string, filePaths: string[]): Promise<{ fileCount: number }> {
    if (!filePaths || filePaths.length === 0) return { fileCount: 0 }
    const resolved = await this.resolveFilePaths(filePaths)
    await this.waitForSelector(selector, { timeout: 15000 })

    let count = 0
    for (const filePath of resolved) {
      const uniqueId = `__drop_${Date.now()}_${Math.random().toString(36).slice(2)}`
      try {
        await this.exec(`
          var b = resolveSelector(${safeJS(selector)});
          if (!b) throw new Error("Drop target not found");
          var c = b.ownerDocument;
          try { b.scrollIntoView({behavior:'instant', block:'center'}); } catch (e) {}
          var a = c.createElement('INPUT');
          a.setAttribute('type', 'file');
          a.setAttribute('multiple', 'true');
          a.setAttribute('data-drop-id', ${safeJS(uniqueId)});
          a.setAttribute('style', 'position:fixed;z-index:2147483647;left:0;top:0;opacity:0;');
          a.onchange = function() {
            var files = Array.from(this.files || []);
            var dt = null;
            try {
              dt = new DataTransfer();
              files.forEach(function(file) { dt.items.add(file); });
            } catch (e) {
              dt = {
                items: [],
                files: this.files,
                types: ['Files'],
                effectAllowed: 'all',
                dropEffect: 'copy',
                setData: function(){},
                getData: function(){ return ''; },
                clearData: function(){},
                setDragImage: function(){}
              };
            }
            dt.effectAllowed = 'all';
            dt.dropEffect = 'copy';

            var target = b;
            var isEditor = false;
            try {
              isEditor = b.isContentEditable || b.matches('textarea, [role="textbox"]');
            } catch (e) {}
            if (!isEditor) {
              target = b.querySelector('[contenteditable]:not([contenteditable="false"])')
                || b.querySelector('[role="textbox"]')
                || b.querySelector('textarea')
                || b;
            }

            ['dragenter', 'dragover', 'drop'].forEach(function(name) {
              var eventInit = { bubbles: true, cancelable: true, composed: true, dataTransfer: dt, view: c.defaultView };
              var d;
              try {
                d = new DragEvent(name, eventInit);
              } catch (e) {
                d = c.createEvent('DragEvent');
                d.initEvent(name, true, true);
              }
              try { Object.defineProperty(d, 'dataTransfer', { value: dt }); } catch (e) {}
              target.dispatchEvent(d);
            });

            if (a.parentElement) a.parentElement.removeChild(a);
          };
          c.documentElement.appendChild(a);
          a.getBoundingClientRect();
          return ${safeJS(uniqueId)};
        `)

        try { this.wc.debugger.attach('1.3') } catch {}
        try {
          const { root } = await this.wc.debugger.sendCommand('DOM.getDocument', {})
          const { nodeId } = await this.wc.debugger.sendCommand('DOM.querySelector', {
            nodeId: root.nodeId,
            selector: `[data-drop-id="${uniqueId}"]`
          })
          if (!nodeId) throw new Error('Cannot locate drop input via CDP')
          await this.wc.debugger.sendCommand('DOM.setFileInputFiles', { nodeId, files: [filePath] })
          await this.exec(`
            var el = document.querySelector('[data-drop-id="${uniqueId}"]');
            if (el) {
              el.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
              el.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
            }
          `)
          count++
          await new Promise(r => setTimeout(r, 2000))
        } finally {
          try { this.wc.debugger.detach() } catch {}
        }
      } catch (err) {
        console.error(`[PageController] dropFile failed for ${filePath}:`, err)
      }
    }
    return { fileCount: count }
  }

  /** Drag-and-drop file vào selector trong document chính hoặc iframe cùng origin. */
  async dropFileDeep(selector: string, filePaths: string[]): Promise<{ fileCount: number }> {
    if (!filePaths || filePaths.length === 0) return { fileCount: 0 }
    const resolved = await this.resolveFilePaths(filePaths)

    const hasTarget = await this.exec<boolean>(`
      function resolveDeepSelector(selector) {
        function resolveIn(doc) {
          try {
            if (selector.startsWith('/') || selector.startsWith('(')) {
              var result = doc.evaluate(selector, doc, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
              for (var i = 0; i < result.snapshotLength; i++) {
                var node = result.snapshotItem(i);
                if (node) return node;
              }
              return null;
            }
            return doc.querySelector(selector);
          } catch (e) {
            return null;
          }
        }
        var target = resolveIn(document);
        if (target) return target;
        var frames = Array.from(document.querySelectorAll('iframe'));
        for (var i = 0; i < frames.length; i++) {
          try {
            var doc = frames[i].contentDocument || (frames[i].contentWindow && frames[i].contentWindow.document);
            if (!doc) continue;
            target = resolveIn(doc);
            if (target) return target;
          } catch (e) {}
        }
        return null;
      }
      return !!resolveDeepSelector(${safeJS(selector)});
    `).catch(() => false)

    if (!hasTarget) {
      throw new Error('Drop target not found')
    }

    let count = 0
    for (const filePath of resolved) {
      const uniqueId = `__drop_deep_${Date.now()}_${Math.random().toString(36).slice(2)}`
      try {
        await this.exec(`
          function resolveDeepSelector(selector) {
            function resolveIn(doc) {
              try {
                if (selector.startsWith('/') || selector.startsWith('(')) {
                  var result = doc.evaluate(selector, doc, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
                  for (var i = 0; i < result.snapshotLength; i++) {
                    var node = result.snapshotItem(i);
                    if (node) return node;
                  }
                  return null;
                }
                return doc.querySelector(selector);
              } catch (e) {
                return null;
              }
            }
            var target = resolveIn(document);
            if (target) return target;
            var frames = Array.from(document.querySelectorAll('iframe'));
            for (var i = 0; i < frames.length; i++) {
              try {
                var doc = frames[i].contentDocument || (frames[i].contentWindow && frames[i].contentWindow.document);
                if (!doc) continue;
                target = resolveIn(doc);
                if (target) return target;
              } catch (e) {}
            }
            return null;
          }
          var selector = ${safeJS(selector)};
          var b = resolveDeepSelector(selector);
          if (!b) throw new Error("Drop target not found");
          try { b.scrollIntoView({behavior:'instant', block:'center'}); } catch (e) {}
          var a = document.createElement('INPUT');
          a.setAttribute('type', 'file');
          a.setAttribute('multiple', 'true');
          a.setAttribute('data-drop-id', ${safeJS(uniqueId)});
          a.setAttribute('style', 'position:fixed;z-index:2147483647;left:0;top:0;opacity:0;');
          a.onchange = function() {
            var target = resolveDeepSelector(selector);
            if (!target) throw new Error("Drop target not found");
            var c = target.ownerDocument || document;
            var win = c.defaultView || window;
            var files = Array.from(this.files || []);
            var dt = null;
            try {
              dt = new win.DataTransfer();
              files.forEach(function(file) { dt.items.add(file); });
            } catch (e) {
              dt = {
                items: [],
                files: this.files,
                types: ['Files'],
                effectAllowed: 'all',
                dropEffect: 'copy',
                setData: function(){},
                getData: function(){ return ''; },
                clearData: function(){},
                setDragImage: function(){}
              };
            }
            dt.effectAllowed = 'all';
            dt.dropEffect = 'copy';

            var targets = [];
            function addTarget(el) {
              if (el && targets.indexOf(el) === -1) targets.push(el);
            }
            addTarget(target);
            try { addTarget(target.querySelector('[contenteditable="true"]')); } catch (e) {}
            try { addTarget(target.querySelector('[role="textbox"]')); } catch (e) {}
            try { addTarget(c.querySelector('[role="dialog"] [contenteditable="true"]')); } catch (e) {}
            try { addTarget(c.querySelector('[role="dialog"]')); } catch (e) {}

            ['dragenter', 'dragover', 'drop'].forEach(function(name) {
              targets.forEach(function(item) {
                var eventInit = { bubbles: true, cancelable: true, composed: true, dataTransfer: dt, view: win };
                var event;
                try {
                  event = new win.DragEvent(name, eventInit);
                } catch (e) {
                  event = c.createEvent('DragEvent');
                  event.initEvent(name, true, true);
                }
                try { Object.defineProperty(event, 'dataTransfer', { value: dt }); } catch (e) {}
                item.dispatchEvent(event);
              });
            });

            if (a.parentElement) a.parentElement.removeChild(a);
          };
          document.documentElement.appendChild(a);
          a.getBoundingClientRect();
          return ${safeJS(uniqueId)};
        `)

        try { this.wc.debugger.attach('1.3') } catch {}
        try {
          const { root } = await this.wc.debugger.sendCommand('DOM.getDocument', {})
          const { nodeId } = await this.wc.debugger.sendCommand('DOM.querySelector', {
            nodeId: root.nodeId,
            selector: `[data-drop-id="${uniqueId}"]`
          })
          if (!nodeId) throw new Error('Cannot locate deep drop input via CDP')
          await this.wc.debugger.sendCommand('DOM.setFileInputFiles', { nodeId, files: [filePath] })
          await this.exec(`
            var el = document.querySelector('[data-drop-id="${uniqueId}"]');
            if (el) {
              el.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
              el.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
            }
          `)
          count++
          await new Promise(r => setTimeout(r, 2000))
        } finally {
          try { this.wc.debugger.detach() } catch {}
        }
      } catch (err) {
        console.error(`[PageController] dropFileDeep failed for ${filePath}:`, err)
      }
    }
    return { fileCount: count }
  }

  /** Resolve data: URI thành temp file paths. Trả filesystem paths. */
  private async resolveFilePaths(paths: string[]): Promise<string[]> {
    const { writeFileSync, existsSync } = await import('fs')
    const { join: pathJoin } = await import('path')
    const { tmpdir } = await import('os')
    const out: string[] = []
    for (let i = 0; i < paths.length; i++) {
      const fp = paths[i]
      if (fp.startsWith('data:')) {
        const m = fp.match(/^data:([^;]+);base64,(.+)$/)
        if (!m) throw new Error(`Invalid data URI at index ${i}`)
        const ext = m[1].split('/')[1] || 'png'
        const buf = Buffer.from(m[2], 'base64')
        const tmp = pathJoin(tmpdir(), `upload_${Date.now()}_${i}.${ext}`)
        writeFileSync(tmp, buf)
        out.push(tmp)
      } else if (/^https?:\/\//i.test(fp)) {
        throw new Error('URL media phải được resolve/download trước khi upload file.')
      } else {
        if (!existsSync(fp)) console.warn(`[PageController] file not found: ${fp}`)
        out.push(fp)
      }
    }
    return out
  }
}

/**
 * Registry mapping accountId → PageController. Engine v2 lookup PageController
 * theo account hiện tại để chạy block. Đăng ký bởi BrowserPage qua IPC khi
 * webview mount/unmount.
 *
 * Pattern này tách biệt với WebviewRegistry cũ (bên webviewController.ts) để
 * v2 không phụ thuộc engine cũ — sau khi drop engine cũ chỉ cần xóa file kia.
 */
export class PageControllerRegistry {
  private map = new Map<number, PageController>()

  register(accountId: number, wc: WebContents): void {
    this.map.set(accountId, new PageController(wc))
  }

  unregister(accountId: number): void {
    this.map.delete(accountId)
  }

  get(accountId: number): PageController | null {
    return this.map.get(accountId) ?? null
  }

  isRegistered(accountId: number): boolean {
    return this.map.has(accountId)
  }
}
