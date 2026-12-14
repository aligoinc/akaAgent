/**
 * Một lượt data của chiến dịch đăng tin BĐS (web_post_<trang>, đợt 2): mỗi chiến dịch một tin, data `listing:<mã tin gốc>`. Phương án
 * docs/BDS_LISTING_POST_PLAN.md mục 3.10–3.12.
 *
 * Việc trên trang nằm ở các block "[engine] web_post_<trang>_*" trong DB (sửa khi trang đổi giao diện không cần phát hành app). Ở đây: đọc
 * tin gốc, đổi sang dữ liệu của trang, tải ảnh về máy, chạy block theo thứ tự, so phí trang báo với phí tối đa, ghi dấu "sắp gửi" ngay trước
 * cú bấm gửi, báo kết quả. Đã bấm gửi mà không rõ kết quả thì không gửi lại (chống đăng trùng, chống trừ tiền hai lần).
 *
 * Không phụ thuộc Electron: bài kiểm chạy hàm này với block giả (scripts/listing-post/runner-smoke.cjs).
 */
import {
  LISTING_SITE_LABELS, listingInputUid, type ListingCampaignSettings, type ListingDraft, type ListingPhoto, type ListingSite, type ListingSiteSpec
} from '../../../shared/listingPost'
import {
  LISTING_CAPTCHA_MAX_ATTEMPTS, LISTING_POST_BLOCKS, LISTING_POST_ERRORS, LISTING_POST_TEXT, buildListingPostRunInput, listingFeeAllowed,
  type ListingPostErrorKey, type ListingPostRunInput
} from '../../../shared/listingPostRun'
import type { RawOutcome, WorkflowMilestone, WorkflowStop, WorkflowTargetApi, WorkflowTargetEnd } from '../../../../packages/campaign-engine/src/index'
import type { WebBlockRun } from './webScanTarget'
import { listingPostIdFromInputUid, type ListingSourceDraft } from '../../../shared/listingSource'

export interface StoredListing { id: number; draft: ListingDraft; media: ListingPhoto[] }

export interface ListingPostTargetDeps {
  api: WorkflowTargetApi
  site: ListingSite
  actionCode: string
  actionName: string
  /** extraSettings.listingPost của chiến dịch (null = chiến dịch thiếu cấu hình). */
  settings: ListingCampaignSettings | null
  spec: ListingSiteSpec | null
  loadListing(id: number): Promise<StoredListing | null>
  /** Ảnh của tin ra đường dẫn trên máy (tải từ kho nếu cần). Ném lỗi khi ảnh không dùng được. */
  preparePhotos(photos: readonly ListingPhoto[]): Promise<{ paths: string[]; cleanup(): void }>
  runBlock(name: string, input: Record<string, unknown>): Promise<WebBlockRun>
  /**
   * Trang đòi mã an toàn (Alonhadat): hiện ảnh mã cho khách gõ, trả mã hoặc null (khách bấm Để sau / hết giờ / không có cửa sổ). Không có hàm
   * này thì coi như không ai gõ.
   */
  askCaptcha?(request: { site: ListingSite; image: string; attempt: number }, signal: AbortSignal): Promise<string | null>
  /**
   * Tin đã lên trang (hoặc đã tạo mà chờ thanh toán): ghi để đọc lại trạng thái duyệt về sau (listingReviewWatcher). Gọi sau khi đã báo kết quả;
   * lỗi không ảnh hưởng kết quả của tin.
   */
  trackReview?(posted: { listingPostId: number; listingId: string; link: string | null; siteStatus: string | null; title: string; unpaid: boolean }): Promise<unknown>
  /**
   * Chỉ để kiểm thử (biến môi trường AKA_LISTING_POST_STOP_BEFORE_SUBMIT=1 của máy dev): điền form như thật rồi dừng trước dấu "sắp gửi" và cú
   * bấm đăng (Alonhadat dừng trước bước mã an toàn). Không đăng, không tính lượt; tin về hàng đợi, chiến dịch tạm dừng để không chạy lại.
   */
  stopBeforeSubmit?: boolean
  /** Kết quả từng block khi chạy thử (ghi log để xem trang đã nhận gì). */
  onDryRunStep?(block: string, output: Record<string, unknown>): void
  /**
   * Chỉ khi chạy thử, và máy dev đặt thêm AKA_LISTING_POST_AUDIT_SCRIPT: điền xong thì đọc form trên trang (ô trang đánh dấu bắt buộc mà còn trống,
   * lỗi trang đang hiện) để quét các loại tin mà trang chỉ kiểm lúc bấm đăng (Nhà Tốt, Alonhadat, Guland). Kết quả ghi vào câu dừng chạy thử.
   */
  dryRunAudit?(): Promise<WebBlockRun>
  /**
   * Tin lỗi sau khi đã chạy bước trên trang: chụp ảnh + DOM của trang lúc đó (như engine Facebook: lưu cùng kho trên máy, chỉ gửi về khi có
   * yêu cầu chẩn đoán), trả mã ảnh hoặc null. Không gọi khi lượt bị ngắt, hay khi chạy thử dừng trước nút đăng (lỗi thật lúc chạy thử vẫn chụp).
   */
  captureEvidence?(failure: { block: string; code: string; message: string | null }): Promise<string | null>
}

/** Lượt bị ngắt (tạm dừng, thoát app): trang không có lỗi gì để chụp. */
const NO_EVIDENCE_CODES = new Set(['err_engine_cancelled', 'err_engine_interrupted_while_sending'])

class PostStop {
  constructor(readonly key: ListingPostErrorKey | 'challenge' | 'network' | 'cancelled' | 'block_failed', readonly message?: string) {}
}

const str = (value: unknown): string => typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim()
const obj = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const isNetworkError = (message: string): boolean => /\bERR_[A-Z_]+\b|net::|ECONNRESET|ETIMEDOUT|ENOTFOUND|fetch failed|Mở trang quá \d+ giây/i.test(message)
const firstText = (value: unknown): string => Array.isArray(value) ? value.map(str).filter(Boolean)[0] || '' : str(value)

/** Mã trang trả về khi block dừng trước cú bấm gửi → lý do dừng. */
function stopOf(site: ListingSite, out: Record<string, unknown>): PostStop {
  const name = LISTING_SITE_LABELS[site]
  if (out.challenge === true) return new PostStop('challenge', str(out.title))
  if (out.loginRequired === true) return new PostStop('loginRequired')
  if (out.quota === true) return new PostStop('siteQuota', site === 'alonhadat' ? 'tài khoản chưa được chứng thực chỉ đăng được 2 tin' : str(out.message) || 'hết số tin được đăng')
  if (out.contactMissing === true) return new PostStop('listingInvalid', `Tài khoản ${name} chưa có tên hoặc số điện thoại liên hệ, cập nhật trên trang rồi bấm Tiếp tục`)
  if (out.addressNotFound) return new PostStop('siteRejected', `${name} không có địa chỉ "${str(out.addressNotFound)}" của tin trong danh sách`)
  // Câu anh duyệt 09/12/2026 (Guland bắt buộc chọn đường trong danh sách của khu vực).
  if (typeof out.streetNotInList === 'string') {
    return new PostStop('siteRejected', `${name} không có đường "${str(out.streetNotInList)}" trong danh sách đường của khu vực này (${name} bắt buộc chọn đường trong danh sách)`)
  }
  // Trang không tải được danh sách địa điểm (máy chủ của trang lỗi / mạng): chưa gửi gì, thử lại như lỗi mạng.
  if (out.loadError) return new PostStop('network', `${name} không tải được danh sách địa điểm: ${str(out.loadError)}`)
  if (Array.isArray(out.errors) && out.errors.length) return new PostStop('siteRejected', firstText(out.errors))
  if (out.packageNotFound || out.daysNotFound) return new PostStop('layoutChanged', out.packageNotFound ? 'không thấy gói tin thường' : `không có lựa chọn ${str(out.daysNotFound)} ngày`)
  return new PostStop('layoutChanged', str(out.field) || 'form')
}

export async function runListingPostTarget(deps: ListingPostTargetDeps): Promise<WorkflowTargetEnd> {
  const { api, site, actionCode, actionName } = deps
  const name = LISTING_SITE_LABELS[site]
  const step: WorkflowMilestone = { key: 'post', actionCode, actionName, quietOk: true }
  let marked = false
  let cleanup: (() => void) | null = null
  /** Bước cuối đã chạy trên trang (null: chưa chạy bước nào, lỗi không phải của trang). */
  let lastBlock: string | null = null

  const checkStop = (): void => {
    if (api.signal.aborted || api.shouldStop()) throw new PostStop('cancelled')
  }
  const run = async (block: string, input: Record<string, unknown>): Promise<Record<string, unknown>> => {
    checkStop()
    lastBlock = block
    const result = await deps.runBlock(block, input)
    if (!result.ok) {
      if (api.signal.aborted) throw new PostStop('cancelled')
      throw new PostStop(isNetworkError(result.error) ? 'network' : 'block_failed', result.error)
    }
    const output = obj(result.output)
    if (deps.stopBeforeSubmit) deps.onDryRunStep?.(block, output)
    return output
  }
  /** Chạy thử: dừng trước cú bấm gửi (tin về hàng đợi, chiến dịch tạm dừng như WP06), không ghi dấu "sắp gửi". */
  class DryRunStop { constructor(readonly audit: string) {} }
  const dryRunCheckpoint = async (): Promise<void> => {
    if (!deps.stopBeforeSubmit) return
    checkStop()
    let audit = ''
    if (deps.dryRunAudit) {
      const result = await deps.dryRunAudit().catch(error => ({ ok: false as const, error: error instanceof Error ? error.message : String(error) }))
      const output = result.ok ? obj(result.output) : { error: result.error }
      deps.onDryRunStep?.('audit', output)
      audit = JSON.stringify(output)
    }
    throw new DryRunStop(audit)
  }

  const fail = (key: PostStop['key'], message: string | undefined, phase: 'before_send' | 'in_flight' | 'after_send'): RawOutcome => {
    const errorCode = key === 'challenge' ? 'err_web_scan_challenge'
      : key === 'network' ? 'err_network_offline'
      : key === 'cancelled' ? (phase === 'before_send' ? 'err_engine_cancelled' : 'err_engine_interrupted_while_sending')
      : key === 'block_failed' ? (phase === 'before_send' ? 'err_undefined' : 'err_engine_unknown_delivery')
      : LISTING_POST_ERRORS[key].code
    return { ok: false, phase, signal: { kind: 'block', code: `web_post:${key}`, errorCode, ...(message ? { message: message.slice(0, 500) } : {}) } }
  }
  const withEvidence = async (raw: RawOutcome): Promise<RawOutcome> => {
    if (raw.ok || !lastBlock || !deps.captureEvidence || raw.signal.kind !== 'block' || api.signal.aborted
      || NO_EVIDENCE_CODES.has(raw.signal.errorCode ?? '')) return raw
    const screenshotId = await deps.captureEvidence({ block: lastBlock, code: raw.signal.errorCode || raw.signal.code || 'unknown',
      message: raw.signal.message ?? null }).catch(() => null)
    return screenshotId ? { ...raw, signal: { ...raw.signal, screenshotId } } : raw
  }
  const end = async (raw: RawOutcome, evidence = true): Promise<WorkflowTargetEnd> => {
    const res = await api.reportMilestone(step, evidence ? await withEvidence(raw) : raw)
    if ('stop' in res) return res as WorkflowStop
    return { done: true }
  }

  try {
    // 1. Tin gốc + dữ liệu của trang
    const settings = deps.settings
    // Chiến dịch Copy từ nguồn: mỗi dòng data là một tin ("listing:<mã tin gốc>"), giá trị riêng của trang lưu trong tin gốc.
    const sourceMode = settings?.source === true
    const listingPostId = sourceMode ? listingPostIdFromInputUid(api.target.uid) : settings?.listingPostId
    if (!settings || settings.site !== site || !Number.isSafeInteger(listingPostId) || !listingPostId || listingPostId <= 0 || !deps.spec) {
      throw new PostStop('listingInvalid', 'Chiến dịch thiếu thông tin tin đăng')
    }
    if (!sourceMode && str(api.target.uid) && str(api.target.uid) !== listingInputUid(listingPostId)) {
      throw new PostStop('listingInvalid', 'Dữ liệu của chiến dịch không khớp tin đăng')
    }
    const listing = await deps.loadListing(listingPostId)
    if (!listing) throw new PostStop('listingInvalid', 'Không còn tin đăng gốc')
    const overrides = sourceMode ? ((listing.draft as ListingSourceDraft).siteOverrides?.[site] ?? {}) : settings.overrides || {}
    const input: ListingPostRunInput = buildListingPostRunInput(listing.draft, deps.spec, overrides, settings.settings || null)
    if (input.issues.length) throw new PostStop('listingInvalid', input.issues[0])
    checkStop()

    // 2. Ảnh
    let paths: string[] = []
    try {
      const prepared = await deps.preparePhotos(listing.draft.photos)
      paths = prepared.paths
      cleanup = prepared.cleanup
    } catch (error) {
      throw new PostStop('photos', error instanceof Error ? error.message : String(error))
    }

    // 3. Điền form tới trước cú bấm gửi
    let fee: number | null = null
    if (site === 'batdongsan') {
      const filled = await run(LISTING_POST_BLOCKS.batdongsanFill, { values: input.values, typed: input.typed })
      if (filled.step !== 2) throw stopOf(site, filled)
      const photos = await run(LISTING_POST_BLOCKS.batdongsanPhotos, { paths })
      if (photos.step !== 3) throw Array.isArray(photos.errors) ? new PostStop('photos', firstText(photos.errors)) : stopOf(site, photos)
      const config = await run(LISTING_POST_BLOCKS.batdongsanConfig, { packageType: input.packageType, days: input.days })
      if (typeof config.fee !== 'number') throw stopOf(site, config)
      fee = config.fee
      api.progress(LISTING_POST_TEXT.fee(site, fee), 'info')
      if (!listingFeeAllowed(fee, input.maxFeeVnd)) {
        throw new PostStop('feeOverMax', `${name} báo phí ${fee.toLocaleString('vi-VN')} đ, mức tối đa đã đặt ${(input.maxFeeVnd ?? 0).toLocaleString('vi-VN')} đ`)
      }
    } else if (site === 'nhatot') {
      const filled = await run(LISTING_POST_BLOCKS.nhatotFill, { values: input.values, typed: input.typed, poster: input.poster, paths })
      if (filled.ready !== true) throw Array.isArray(filled.errors) && /ảnh|video/i.test(firstText(filled.errors)) ? new PostStop('photos', firstText(filled.errors)) : stopOf(site, filled)
    } else if (site === 'alonhadat') {
      const filled = await run(LISTING_POST_BLOCKS.alonhadatFill, { values: input.values, typed: input.typed, paths })
      if (filled.ready !== true) throw Array.isArray(filled.errors) && /ảnh|MB/i.test(firstText(filled.errors)) ? new PostStop('photos', firstText(filled.errors)) : stopOf(site, filled)
      await dryRunCheckpoint()
      // Mã an toàn: khách gõ trong app, app hỏi trang mã có đúng không (chưa gửi tin); sai thì trang đổi mã, hỏi lại.
      let image = str(filled.captcha)
      for (let attempt = 0; ; attempt++) {
        if (!image) throw new PostStop('layoutChanged', 'không thấy ảnh mã an toàn')
        const code = deps.askCaptcha ? str(await deps.askCaptcha({ site, image, attempt }, api.signal)) : ''
        checkStop()
        if (!code) throw new PostStop('captcha', attempt ? `nhập sai mã ${attempt} lần rồi bỏ qua` : 'chưa ai nhập mã')
        const checked = await run(LISTING_POST_BLOCKS.alonhadatCaptcha, { code })
        if (checked.match === true) break
        if (checked.layoutChanged) throw stopOf(site, checked)
        if (attempt + 1 >= LISTING_CAPTCHA_MAX_ATTEMPTS) throw new PostStop('captcha', `nhập sai mã ${attempt + 1} lần`)
        image = str(checked.captcha)
      }
    } else if (site === 'cafeland') {
      const filled = await run(LISTING_POST_BLOCKS.cafelandFill, { values: input.values, typed: input.typed, paths })
      if (filled.ready !== true) throw Array.isArray(filled.errors) && /ảnh|image/i.test(firstText(filled.errors)) ? new PostStop('photos', firstText(filled.errors)) : stopOf(site, filled)
      // Chỉ đăng Tin Thường miễn phí: trang báo phí khác 0 thì không gửi.
      if (typeof filled.fee !== 'number') throw new PostStop('layoutChanged', 'không đọc được phí đăng tin')
      fee = filled.fee
      if (fee !== 0) throw new PostStop('feeOverMax', `${name} báo phí ${fee.toLocaleString('vi-VN')} đ cho tin thường miễn phí`)
    } else if (site === 'guland') {
      // Tin thường miễn phí (trang không có gói trả phí cho ký gửi).
      const filled = await run(LISTING_POST_BLOCKS.gulandFill, { values: input.values, typed: input.typed, poster: input.poster, paths })
      if (filled.ready !== true) throw filled.photos === true ? new PostStop('photos', firstText(filled.errors) || 'không tải được ảnh') : stopOf(site, filled)
    } else if (site === 'muaban') {
      // Chỉ "Tin miễn phí". Cú bấm "Tiếp tục" đầu tiên đã tạo tin trên tài khoản, nên block hỏi trước tài khoản còn lượt miễn phí không (WP10).
      const filled = await run(LISTING_POST_BLOCKS.muabanFill, { values: input.values, typed: input.typed, paths })
      if (filled.ready !== true) throw filled.photos === true ? new PostStop('photos', firstText(filled.errors) || 'không tải được ảnh') : stopOf(site, filled)
    } else {
      throw new PostStop('listingInvalid', `${name} chưa có bộ đăng tin tự động`)
    }

    // 4. Ghi dấu "sắp gửi" rồi mới bấm gửi
    await dryRunCheckpoint()
    checkStop()
    const begin = await api.beginMilestone(step)
    if (begin !== 'ok') {
      if ('stop' in begin) return begin as WorkflowStop
      return await end({ ok: false, phase: 'before_send', signal: { kind: 'engine', code: `mark_${begin.refused}`, message: begin.refused } })
    }
    marked = true
    const submitBlock = site === 'batdongsan' ? LISTING_POST_BLOCKS.batdongsanSubmit
      : site === 'alonhadat' ? LISTING_POST_BLOCKS.alonhadatSubmit
      : site === 'cafeland' ? LISTING_POST_BLOCKS.cafelandSubmit
      : site === 'guland' ? LISTING_POST_BLOCKS.gulandSubmit
      : site === 'muaban' ? LISTING_POST_BLOCKS.muabanSubmit : LISTING_POST_BLOCKS.nhatotSubmit
    lastBlock = submitBlock
    const result = await deps.runBlock(submitBlock, { resultWaitMs: 90_000, title: str(input.typed?.title) })
    if (!result.ok) {
      // Lỗi khi bấm / chờ kết quả: không biết tin đã gửi chưa.
      return await end(fail(api.signal.aborted ? 'cancelled' : 'block_failed', result.error, 'in_flight'))
    }
    const out = obj(result.output)
    if (out.notClicked === true) {
      // Chưa bấm được nút gửi / trang từ chối trước khi gửi form: tin chưa gửi (dấu "sắp gửi" ghi nhận là chưa giao).
      if (out.captchaWrong === true) return await end(fail('captcha', 'trang báo mã an toàn không đúng lúc gửi', 'before_send'))
      if (out.loginRequired === true) return await end(fail('loginRequired', undefined, 'before_send'))
      return await end(fail(Array.isArray(out.errors) && out.errors.length ? 'siteRejected' : 'layoutChanged',
        firstText(out.errors) || 'không thấy nút gửi tin', 'before_send'))
    }
    if (out.timedOut === true && out.submitted === false) {
      // Bấm rồi mà trang chưa gửi form (vẫn kiểm đăng nhập / mã / ô): tin chưa gửi.
      return await end(fail('layoutChanged', 'trang không gửi tin sau khi bấm nút đăng tin', 'before_send'))
    }
    const track = async (unpaid: boolean, link: string | null) => {
      if (!deps.trackReview || !str(out.listingId)) return
      try {
        await deps.trackReview({ listingPostId, listingId: str(out.listingId), link, siteStatus: str(out.siteStatus) || null,
          title: str(input.typed?.title), unpaid })
      } catch (error) {
        console.warn('[ListingPost] không ghi được tin để theo dõi trạng thái duyệt:', error instanceof Error ? error.message : error)
      }
    }
    if (out.posted === true) {
      const link = str(out.link) || str(out.url)
      api.progress(LISTING_POST_TEXT.posted(site, link), 'success')
      const finished = await end({
        ok: true, customerLog: LISTING_POST_TEXT.posted(site, link),
        data: { listingPost: { site, listingPostId, listingId: str(out.listingId) || null, link: link || null, fee, siteStatus: str(out.siteStatus) || null } }
      })
      await track(false, link || null)
      return finished
    }
    if (out.needsTopUp === true) return await end(fail('balance', `${name} báo tài khoản không đủ số dư`, 'before_send'))
    if (out.siteError) {
      // Lỗi ô của form, form không gửi đi (Nhà Tốt kiểm ô khi bấm "Đăng tin"): tin chưa gửi.
      if (out.formErrors === true) return await end(fail('siteRejected', str(out.siteError), 'before_send'))
      // Trang báo lỗi ngay lúc gửi (ô sai, tin trùng…): tin chưa được nhận, không gửi lại.
      return await end(fail('siteRejected', str(out.siteError), 'after_send'))
    }
    if (out.payStep === true) {
      // Tin đã tạo mà chưa hiển thị: Mua Bán (bước 1 tạo tin, nằm ở "Cần mua dịch vụ") hoặc Nhà Tốt (gửi form xong tin chờ trả phí) mà đơn khác 0 đ.
      const created = !str(out.listingId) ? '' : site === 'muaban' ? `; tin ${str(out.listingId)} đã tạo, nằm ở "Cần mua dịch vụ", chưa hiển thị`
        : `; tin ${str(out.listingId)} đã tạo, chưa hiển thị`
      const reason = out.noFree === true ? `${name} không còn "Tin miễn phí" cho tin này`
        : typeof out.fee === 'number' ? `${name} đòi thanh toán ${out.fee.toLocaleString('vi-VN')} đ` : `${name} đòi thanh toán`
      const finished = await end(fail('payStep', reason + created, 'after_send'))
      await track(true, null)
      return finished
    }
    if (out.challenge === true) return await end(fail('challenge', 'Trang đòi xác minh sau khi bấm gửi', 'in_flight'))
    if (str(out.listingId) && out.created === true) {
      return await end(fail('block_failed', `${name} đã tạo tin ${str(out.listingId)} nhưng chưa thấy trang báo kết quả (${str(out.step2 || out.url).slice(0, 120)})`, 'in_flight'))
    }
    return await end(fail('block_failed', `Không thấy trang báo kết quả sau khi gửi (${str(out.url).slice(0, 120)})`, 'in_flight'))
  } catch (error) {
    if (error instanceof DryRunStop) {
      const note = `Chạy thử: đã điền xong form ${name}, dừng trước nút đăng tin (không đăng)${error.audit ? `; form: ${error.audit}` : ''}`
      api.progress(`🧪 ${note}`, 'info')
      return await end(fail('listingInvalid', note, 'before_send'), false)
    }
    if (!(error instanceof PostStop)) throw error
    return await end(fail(error.key, error.message, marked ? 'in_flight' : 'before_send'))
  } finally {
    try { cleanup?.() } catch { /* tệp tạm */ }
  }
}
