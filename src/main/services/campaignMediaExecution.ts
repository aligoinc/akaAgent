import { AsyncLocalStorage } from "node:async_hooks";
import { performance } from "node:perf_hooks";
export const CAMPAIGN_MEDIA_TIMEOUT_CODE = "campaign_media_timeout";

type UploadCallback = (data: { fileUrl: string; fileId: string }) => unknown;
interface MediaExecution {
  controller: AbortController;
  cleanup: Set<() => void>;
  /** A Zalo request other than a file upload (a send, or an unreadable URL) has started: later failures may follow a send. */
  zaloRequestStarted: boolean;
  /** A file upload failed with a transport error before any other Zalo request started. */
  uploadFailedBeforeSend: boolean;
  /** zca-js "file_done" waits of this send still pending (V3 cuts only sends that wait for one). */
  pendingFileDone: number;
  startedAt: number;
  uploads: number;
  firstUploadAt: number | null;
  lastUploadEndAt: number | null;
  lastFileDoneAt: number | null;
  earlyFileDone: number;
  listenerClosed: boolean;
  lateRequestLogged: boolean;
  /** Engine v2 sends only (T10: the old runner keeps today's behaviour): serve an early "file_done" (V2), cut on listener close (V3). */
  serveEarlyFileDone: boolean;
  cutOnListenerClose: boolean;
}

/** Options of one fenced send. The old runner passes none, so its sends behave exactly as before (T10). */
export interface CampaignMediaRunOptions {
  onStats?: (stats: CampaignMediaRunStats) => void;
  /** V2: a "file_done" that arrived before zca-js registered its wait is served to that wait (same fileId, same API session, 5 min). */
  serveEarlyFileDone?: boolean;
  /** V3: the Zalo listener closing while this send waits for "file_done", before any send request, ends it as "not sent". */
  cutOnListenerClose?: boolean;
}

/**
 * Measurements of one fenced send, for the engine v2 technical record `media` (docs/ZALO_VIDEO_SEND_PLAN.md section 3.4). Times are
 * monotonic (performance.now), never Date.now. stage: the last stage reached (upload: files being uploaded; wait_file_done: uploads
 * answered, waiting for Zalo's "file_done"; send: a non-upload Zalo request started; done: the send resolved).
 */
export interface CampaignMediaRunStats {
  stage: "upload" | "wait_file_done" | "send" | "done";
  zaloRequestStarted: boolean;
  uploads: number;
  uploadMs: number | null;
  fileDoneWaitMs: number | null;
  earlyFileDone: number;
  listenerClosed: boolean;
  elapsedMs: number;
  timeoutMs: number;
}

/** The Zalo listener closed while this send waited for "file_done" before any send request: nothing was sent yet (V3). */
export class CampaignMediaListenerClosedError extends Error {
  public readonly code = CAMPAIGN_MEDIA_TIMEOUT_CODE;
  public constructor() {
    super("Kết nối nhận sự kiện của Zalo đã đóng khi đang chờ Zalo xử lý tệp; chưa gửi tin nào cho người nhận này.");
    this.name = "CampaignMediaListenerClosedError";
  }
}

/** How long an early "file_done" is kept for a later wait of the same fileId (T8: single use, same API session, 5 minutes). */
const EARLY_FILE_DONE_TTL_MS = 5 * 60_000;
const EARLY_FILE_DONE_MAX = 500;
const now = (): number => performance.now();
const roundMs = (value: number | null): number | null => value === null ? null : Math.max(0, Math.round(value));

/**
 * Marks the error of a campaign media send whose file upload failed (connection reset, socket closed…) before any other Zalo
 * request: zca-js only calls the send endpoint after every upload finished, so nothing reached the recipient. The engine v2
 * port reads it to classify the failure as "not sent" (NET01) instead of "delivery unknown" (UNK01). Symbol.for so that every
 * bundle of this module shares the key; the same key is used by akaAgentChatApi's runtime copy of this class.
 */
export const CAMPAIGN_MEDIA_UPLOAD_NOT_SENT = Symbol.for("aka-agent.campaign-media.upload-not-sent");

export function isCampaignMediaUploadNotSent(error: unknown): boolean {
  return typeof error === "object" && error !== null &&
    (error as Record<symbol, unknown>)[CAMPAIGN_MEDIA_UPLOAD_NOT_SENT] === true;
}

function markUploadNotSent(error: unknown): void {
  if (typeof error !== "object" || error === null) return;
  try {
    Object.defineProperty(error, CAMPAIGN_MEDIA_UPLOAD_NOT_SENT, { value: true, configurable: true });
  } catch {
    // A frozen error keeps the old classification (delivery unknown), never the reverse.
  }
}

/** zca-js uploadAttachment / upthumb endpoints (…/api/message|group/photo_original/upload, asyncfile/upload, upthumb). */
const ZALO_UPLOAD_PATH = /^\/api\/(?:message|group)\/(?:photo_original\/upload|asyncfile\/upload|upthumb)\/?$/i;
const ZALO_HOST = /(?:^|\.)zalo\.me$/i;

function requestUrl(input: Parameters<typeof fetch>[0]): URL | null {
  try {
    if (typeof input === "string") return new URL(input);
    if (input instanceof URL) return input;
    const url = (input as { url?: unknown } | null)?.url;
    return typeof url === "string" ? new URL(url) : null;
  } catch {
    return null;
  }
}

/**
 * upload: a zca-js file upload (nothing is sent to the recipient yet); zalo: any other Zalo API request, including sends, or a
 * URL that cannot be read (treated as a possible send); other: a non-Zalo request such as downloading the campaign file.
 */
function zaloRequestKind(input: Parameters<typeof fetch>[0]): "upload" | "zalo" | "other" {
  const url = requestUrl(input);
  if (!url) return "zalo";
  if (ZALO_UPLOAD_PATH.test(url.pathname)) return "upload";
  return ZALO_HOST.test(url.hostname) || url.pathname.startsWith("/api/") ? "zalo" : "other";
}

// One async hook for all API sessions. A store contains only owners nested in
// this call chain, not a global registry of sessions or concurrent sends.
const currentExecutions = new AsyncLocalStorage<ReadonlyMap<symbol, MediaExecution>>();

export class CampaignMediaTimeoutError extends Error {
  public readonly code = CAMPAIGN_MEDIA_TIMEOUT_CODE;

  public constructor(timeoutMs: number) {
    super(`Gửi media quá thời gian chờ (${Math.round(timeoutMs / 1_000)} giây). ` +
      "Đã đóng tác vụ; kết quả gửi chưa xác định, không tự gửi lại người nhận này.");
    this.name = "CampaignMediaTimeoutError";
  }
}

function closedError(): Error {
  return Object.assign(new Error("Tác vụ media đã đóng; không thực hiện thêm yêu cầu Zalo."), {
    code: "campaign_runtime_unavailable"
  });
}

/**
 * Fence the SDK's entire async send chain, including continuations after a lost
 * file_done callback or an early Promise.all rejection. A terminal timeout means
 * no more requests can start, not that Zalo definitely rejected an earlier send.
 * Wrap the API context fetch before a campaign send; preserve its proxy transport.
 * SDK utils.request reads ctx.options.polyfill for every request. Never replace global fetch.
 */
export class CampaignMediaExecution {
  private readonly scopeKey = Symbol("campaignMediaExecution");
  private readonly active = new Set<MediaExecution>();
  private stopped = false;
  /**
   * V2: "file_done" that arrived before zca-js registered its wait (the WebSocket event beat the HTTP answer of the last upload chunk),
   * by fileId. zca-js drops such an event, so the send waits until the deadline. Single use, kept 5 minutes (T8).
   */
  private readonly earlyFileDone = new Map<string, { data: { fileUrl: string; fileId: string }; at: number }>();
  /** fileIds whose wait was already served: the listener emits upload_attachment right after calling the wait. */
  private readonly servedFileIds = new Map<string, number>();

  public constructor(private readonly fetcher: typeof fetch = globalThis.fetch) {}

  private currentScope(): MediaExecution | undefined {
    return currentExecutions.getStore()?.get(this.scopeKey);
  }

  private runInScope<T>(scope: MediaExecution, operation: () => T): T {
    const inherited = currentExecutions.getStore();
    if (inherited?.get(this.scopeKey) === scope) return operation();
    // Copy on entry so parallel/nested sends cannot overwrite each other's scope.
    const scopes = new Map(inherited);
    scopes.set(this.scopeKey, scope);
    return currentExecutions.run(scopes, operation);
  }

  public readonly fetch: typeof fetch = async (input, init) => {
    const scope = this.currentScope();
    if (!scope) return this.fetcher(input, init);
    const kind = zaloRequestKind(input);
    if (scope.controller.signal.aborted) {
      // T2: a continuation of an abandoned send tried another request. Blocked; logged once per send as evidence the fence holds.
      if (!scope.lateRequestLogged && kind !== "other") {
        scope.lateRequestLogged = true;
        console.warn("[ZaloMedia] late_request_blocked", { kind, zaloRequestStarted: scope.zaloRequestStarted });
      }
      scope.controller.signal.throwIfAborted();
    }
    const previousSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    const signal = previousSignal
      ? AbortSignal.any([scope.controller.signal, previousSignal])
      : scope.controller.signal;
    if (kind === "zalo") scope.zaloRequestStarted = true;
    if (kind === "upload") {
      scope.uploads++;
      if (scope.firstUploadAt === null) scope.firstUploadAt = now();
    }
    // Both upload and delivery requests (and SDK redirects) pass this fence.
    try {
      const response = await this.fetcher(input, { ...init, signal });
      if (kind === "upload") {
        scope.lastUploadEndAt = now();
        // The upload server (or the account proxy) answered 5xx before any send request: like a transport failure, nothing was sent.
        if (response.status >= 500 && !scope.zaloRequestStarted && !signal.aborted) scope.uploadFailedBeforeSend = true;
      }
      return response;
    } catch (error) {
      // fetch rejects only on transport failure or abort; aborts (deadline, stop) keep the fence's own result.
      if (kind === "upload" && !scope.zaloRequestStarted && !signal.aborted) scope.uploadFailedBeforeSend = true;
      throw error;
    }
  };

  public trackUploadCallbacks(callbacks: Map<string, UploadCallback>): void {
    const originalSet = callbacks.set.bind(callbacks);
    callbacks.set = (key, callback) => {
      const scope = this.currentScope();
      if (!scope) {
        // Unscoped sends (chat, non-campaign) keep the SDK behaviour; only mark the fileId served so recordFileDone ignores it.
        return originalSet(key, (data) => {
          this.servedFileIds.set(String(key), now());
          return callback(data);
        });
      }
      if (scope.controller.signal.aborted) return callbacks;
      let waiting = true;
      const cleanup = () => {
        if (callbacks.get(key) === guarded) callbacks.delete(key);
        scope.cleanup.delete(cleanup);
        if (waiting) {
          waiting = false;
          scope.pendingFileDone--;
        }
      };
      const guarded: UploadCallback = (data) => {
        cleanup();
        if (scope.controller.signal.aborted) return;
        this.servedFileIds.set(String(key), now());
        scope.lastFileDoneAt = now();
        // Restore only this owner's scope, preserving other owners at invocation.
        return this.runInScope(scope, () => callback(data));
      };
      scope.cleanup.add(cleanup);
      scope.pendingFileDone++;
      // Scoped entries live only until completion/deadline, without the SDK's
      // five-minute timer (which can also delete a later entry for the key).
      Map.prototype.set.call(callbacks, key, guarded);
      // V2: "file_done" of this fileId already arrived: serve it once, on a later tick like the listener would.
      const early = scope.serveEarlyFileDone ? this.takeEarlyFileDone(String(key)) : null;
      if (early) {
        scope.earlyFileDone++;
        setImmediate(() => {
          if (callbacks.get(key) !== guarded) return;
          callbacks.delete(key);
          void guarded(early);
        });
      }
      return callbacks;
    };
  }

  /**
   * V2: the listener emitted upload_attachment ("file_done"). If no wait of this fileId was served, keep it for a later registration
   * of the same fileId in this API session. fileId is issued per upload (uploadAttachment.js), so a retry never matches an old one.
   */
  public recordFileDone(data: { fileUrl?: unknown; fileId?: unknown } | null | undefined): void {
    const fileId = String(data?.fileId ?? "").trim();
    if (!fileId) return;
    this.prune();
    if (this.servedFileIds.delete(fileId)) return;
    if (this.earlyFileDone.size >= EARLY_FILE_DONE_MAX) {
      const oldest = this.earlyFileDone.keys().next().value;
      if (oldest !== undefined) this.earlyFileDone.delete(oldest);
    }
    this.earlyFileDone.set(fileId, { data: { fileUrl: String(data?.fileUrl ?? ""), fileId }, at: now() });
  }

  private takeEarlyFileDone(fileId: string): { fileUrl: string; fileId: string } | null {
    this.prune();
    const entry = this.earlyFileDone.get(fileId);
    if (!entry) return null;
    this.earlyFileDone.delete(fileId);
    return entry.data;
  }

  private prune(): void {
    const cutoff = now() - EARLY_FILE_DONE_TTL_MS;
    for (const [key, entry] of this.earlyFileDone) if (entry.at < cutoff) this.earlyFileDone.delete(key);
    for (const [key, at] of this.servedFileIds) if (at < cutoff) this.servedFileIds.delete(key);
  }

  /**
   * V3: the Zalo listener closed (it emits "disconnected" on every close). A "file_done" sent while it is down is lost, so a send still
   * waiting for one, before any send request (T1), is cut now as "not sent" instead of waiting for the deadline.
   */
  public noteListenerClosed(): void {
    for (const scope of this.active) {
      if (scope.cutOnListenerClose && scope.pendingFileDone > 0 && !scope.zaloRequestStarted && !scope.controller.signal.aborted) {
        scope.listenerClosed = true;
        scope.controller.abort(new CampaignMediaListenerClosedError());
      }
    }
  }

  private stats(scope: MediaExecution, timeoutMs: number, done: boolean): CampaignMediaRunStats {
    const at = now();
    const stage: CampaignMediaRunStats["stage"] = done ? "done"
      : scope.zaloRequestStarted ? "send"
        : scope.pendingFileDone > 0 || (scope.uploads > 0 && scope.lastUploadEndAt !== null) ? "wait_file_done" : "upload";
    return {
      stage,
      zaloRequestStarted: scope.zaloRequestStarted,
      uploads: scope.uploads,
      uploadMs: scope.firstUploadAt === null ? null : roundMs((scope.lastUploadEndAt ?? at) - scope.firstUploadAt),
      fileDoneWaitMs: scope.lastUploadEndAt === null || scope.pendingFileDone === 0 && scope.lastFileDoneAt === null ? null
        : roundMs((scope.pendingFileDone > 0 ? at : scope.lastFileDoneAt ?? at) - scope.lastUploadEndAt),
      earlyFileDone: scope.earlyFileDone,
      listenerClosed: scope.listenerClosed,
      elapsedMs: Math.round(at - scope.startedAt),
      timeoutMs
    };
  }

  public async run<T>(operation: () => Promise<T>, timeoutMs: number, options: CampaignMediaRunOptions = {}): Promise<T> {
    if (this.stopped) throw closedError();
    const scope: MediaExecution = {
      controller: new AbortController(), cleanup: new Set(), zaloRequestStarted: false, uploadFailedBeforeSend: false,
      pendingFileDone: 0, startedAt: now(), uploads: 0, firstUploadAt: null, lastUploadEndAt: null, lastFileDoneAt: null,
      earlyFileDone: 0, listenerClosed: false, lateRequestLogged: false,
      serveEarlyFileDone: options.serveEarlyFileDone === true, cutOnListenerClose: options.cutOnListenerClose === true
    };
    let completed = false;
    this.active.add(scope);
    const timeout = setTimeout(() => scope.controller.abort(new CampaignMediaTimeoutError(timeoutMs)), timeoutMs);
    timeout.unref();
    let onAbort!: () => void;
    const cancelled = new Promise<never>((_resolve, reject) => {
      onAbort = () => reject(scope.controller.signal.reason);
      scope.controller.signal.addEventListener("abort", onAbort, { once: true });
    });
    return this.runInScope(scope, async () => {
      try {
        const result = await Promise.race([Promise.resolve().then(operation), cancelled]);
        completed = true;
        return result;
      } catch (error) {
        // Checked before `finally` closes the scope: an abort here is the deadline or a stop, which keep their own codes.
        if (scope.uploadFailedBeforeSend && !scope.zaloRequestStarted && !scope.controller.signal.aborted) {
          markUploadNotSent(error);
        }
        // V1 / V3: the deadline or a closed listener ended the send while only uploads had run, so nothing reached the recipient (T1).
        // The fence is already aborted (no later request can start, T2) and `finally` removes the waits before the caller sees the error.
        // The error keeps its code and text (campaign_media_timeout) for the old runner, which ignores the mark.
        const reason = scope.controller.signal.aborted ? scope.controller.signal.reason : null;
        if (!scope.zaloRequestStarted && error === reason &&
            (reason instanceof CampaignMediaTimeoutError || reason instanceof CampaignMediaListenerClosedError)) {
          markUploadNotSent(error);
        }
        throw error;
      } finally {
        try {
          options.onStats?.(this.stats(scope, timeoutMs, completed));
        } catch {
          // Measurements must never change the send result.
        }
        clearTimeout(timeout);
        scope.controller.signal.removeEventListener("abort", onAbort);
        // Also close siblings after an ordinary Promise.all rejection.
        // Keep the aborted context on late continuations; clearing/disabling the
        // shared storage would let them fall back to the unscoped transport.
        scope.controller.abort(closedError());
        for (const cleanup of [...scope.cleanup]) cleanup();
        this.active.delete(scope);
      }
    });
  }

  public stop(): void {
    this.stopped = true;
    // A stopped session may already have sent bytes. Never classify an active
    // send as "runtime unavailable", which allows the worker to retry input.
    for (const scope of this.active) scope.controller.abort(Object.assign(
      new Error("Phiên Zalo đã dừng khi đang gửi media; không tự gửi lại để tránh trùng."),
      { code: "command_result_unknown" }
    ));
  }
}
