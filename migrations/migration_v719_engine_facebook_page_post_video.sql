-- migration_v719_engine_facebook_page_post_video: đăng bài fanpage nhiều Page, video và Reels (docs/FANPAGE_PLAN.md bản 3, anh chốt 04/12/2026).
-- Sinh bằng scripts/build-v719-sql.cjs (nguồn kiểm scripts/fixtures/engine-v2-facebook/v719-live-20261204.json, đoạn code mới
-- scripts/engine-v2-facebook/v719-page-post-tail.fragment.js), không sửa tay. Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST).
--   * Block 2878 "[engine] fb_page_post_api" (bộ cũ 2669 không đổi): dùng lại mã Business trên trang đang mở; "Nick không quản lý Page" (FB58);
--     video tải theo phần, tải xong mới đăng, chờ Facebook xử lý tối đa 10 phút; Reels; lỗi trước lúc đăng trả "chưa gửi".
--     Ảnh như cũ, trừ mất mạng / Facebook lỗi tạm thời trước bước đăng bài: gửi lại rồi NET01 về hàng đợi (bước đăng bài vẫn đóng như cũ).
--   * Mã mới cho fb_post_page: FB58 err_fb_page_not_managed, FB59 err_fb_page_video_failed, FB60 err_fb_page_reels_invalid, FB61 err_fb_page_reels_daily_limit, CFG22 err_media_video_too_large.
-- Gỡ: rollback_v719_engine_facebook_page_post_video.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_n integer;
BEGIN
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE name LIKE 'migration\_v719\_%') THEN
      RAISE EXCEPTION 'V719: sổ migration đã có migration_v719_%%, không chạy lại';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks b JOIN public.auto_engine_block_copies c ON c.engine_block_id = b.id
                  WHERE b.id = 2878 AND b.name = '[engine] fb_page_post_api' AND c.source_block_id = 2669 AND md5(b.code) = 'e8e2097457b5ca0fe6c6a21ab25c8c87') THEN
    RAISE EXCEPTION 'V719: block 2878 khác bản đã đọc (md5 e8e2097457b5ca0fe6c6a21ab25c8c87), đọc lại và sinh lại';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2669 AND md5(code) = 'e8e2097457b5ca0fe6c6a21ab25c8c87') THEN
    RAISE EXCEPTION 'V719: block bộ cũ 2669 khác bản đã đọc';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_engine_block_steps WHERE block_id = 2878;
  IF v_n <> 1 THEN RAISE EXCEPTION 'V719: block 2878 có % dòng danh mục bước, cần 1', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE id = 18 AND block_id = 2878 AND commit_level = 1
                   AND action_code = 'fb_post_page' AND send_ops = '[]'::jsonb AND reviewed_code_md5 = 'e8e2097457b5ca0fe6c6a21ab25c8c87') THEN
    RAISE EXCEPTION 'V719: dòng danh mục bước 18 khác bản đã đọc';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_error WHERE error_code IN ('err_fb_page_not_managed', 'err_fb_page_video_failed', 'err_fb_page_reels_invalid', 'err_fb_page_reels_daily_limit', 'err_media_video_too_large')
               OR public_code IN ('FB58', 'FB59', 'FB60', 'FB61', 'CFG22')) THEN
    RAISE EXCEPTION 'V719: đã có một trong các mã mới';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = 'v719' OR error_code IN ('err_fb_page_not_managed', 'err_fb_page_video_failed', 'err_fb_page_reels_invalid', 'err_fb_page_reels_daily_limit', 'err_media_video_too_large')) THEN
    RAISE EXCEPTION 'V719: đã có chính sách nguồn v719 hoặc của mã mới';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_media_local_file_missing' AND public_code = 'CFG20' AND is_active AND NOT is_delete)
     OR NOT EXISTS (SELECT 1 FROM public.auto_error WHERE error_code = 'err_network_offline' AND public_code = 'NET01' AND is_active AND NOT is_delete) THEN
    RAISE EXCEPTION 'V719: mã CFG20 / NET01 khác bản đã đọc';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_status WHERE id = 21 AND code = 'campaign_detail_failed') THEN
    RAISE EXCEPTION 'V719: trạng thái 21 không phải campaign_detail_failed';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET code = $v719$// Centralized AI rewrite via ai_using.
const __aiRewriteUsingCode = "fb_page_post_api_rewrite";
const __extractAIText = (value) => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value).trim();
  if (Array.isArray(value)) return value.map(__extractAIText).filter(Boolean).join('\n').trim();
  if (typeof value === 'object') {
    const data = value;
    const direct = data.content ?? data.data ?? data.Data ?? data.text ?? data.output ?? data.response ?? data.message ?? data.Message ?? data.answer ?? data.result;
    if (direct !== undefined && direct !== null && direct !== value) {
      const directText = __extractAIText(direct);
      if (directText) return directText;
    }
    try { return JSON.stringify(value); } catch { return String(value); }
  }
  return String(value || '').trim();
};
const __callCentralAI = async (usingCode, payload) => {
  if (!usingCode) throw new Error('Thiếu mã cấu hình AI');
  if (typeof helpers.callAIUsing !== 'function') throw new Error('Runtime chưa hỗ trợ helper callAIUsing');
  const result = await helpers.callAIUsing(usingCode, payload || {});
  if (result && result.unsupported) throw new Error('Runtime chưa hỗ trợ helper callAIUsing');
  if (!result || result.ok !== true) throw new Error(String(result && result.error ? result.error : 'AI lỗi'));
  return result;
};
const __callAIText = async (usingCode, payload) => {
  const result = await __callCentralAI(usingCode, payload);
  return __extractAIText(result && (result.content ?? result.data ?? result.text ?? result.output ?? result.response ?? result.rawResponse ?? result));
};
const __callAIRewriteContent = async (content) => {
  const text = String(content || '');
  return await __callAIText(__aiRewriteUsingCode, {
    content: text,
    question: text,
    source: 'aka_agent'
  });
};

const pageUid = String(vars.pageUid || input.pageUid || vars.inputDataUid || '').trim()
const pageName = String(vars.pageName || input.pageName || vars.inputDataName || '').trim()
const businessUrl = String(vars.businessUrl || input.businessUrl || 'https://business.facebook.com/content_management').trim()
const graphBaseUrl = String(vars.graphBaseUrl || input.graphBaseUrl || 'https://graph.facebook.com').replace(/\/+$/g, '')

if (!pageUid) throw new Error('Thiếu Page ID để đăng bài fanpage')
if (vars.pagePostMode && vars.pagePostMode !== 'api') {
  throw new Error('Đăng bài fanpage trên giao diện chưa được hỗ trợ trong phiên bản này')
}

const formatTemplateDate = (dayKey, formatKey) => {
  const d = new Date()
  const key = String(dayKey || 'TODAY').toUpperCase()
  if (key === 'TOMORROW') d.setDate(d.getDate() + 1)
  if (key === 'YESTERDAY') d.setDate(d.getDate() - 1)
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const yyyy = String(d.getFullYear())
  return String(formatKey || 'DD/MM/YYYY').toUpperCase() === 'MM/DD/YYYY'
    ? mm + '/' + dd + '/' + yyyy
    : dd + '/' + mm + '/' + yyyy
}

const renderContentTemplate = async (raw) => {
  let rendered = String(raw || '')
  if (/#\{\s*FULL_NAME\s*\}/i.test(rendered)) {
    const fullName = String(vars.campaignInputDataName || vars.inputDataName || pageName || '').trim()
    rendered = rendered.replace(/#\{\s*FULL_NAME\s*\}/gi, fullName)
  }
  rendered = rendered.replace(
    /#\{\s*(TODAY|TOMORROW|YESTERDAY)\s*(?:\(\s*(DD\/MM\/YYYY|MM\/DD\/YYYY)\s*\))?\s*\}/gi,
    (_match, dayKey, formatKey) => formatTemplateDate(dayKey, formatKey)
  )
  return rendered
}

const rewriteContentForRun = async (raw) => {
  const original = String(raw || '')
  const content = original.trim()
  if (vars.rewriteContentEachRun !== true || !content) return original
  try {
    const rewritten = await __callAIRewriteContent(content)
    if (!rewritten) throw new Error('AI trả về nội dung không hợp lệ.')
    helpers.log('Đã viết lại nội dung bằng AI')
    return rewritten
  } catch (e) {
    const message = e && e.message ? String(e.message) : String(e)
    helpers.log('AI viết lại nội dung lỗi, dùng nội dung gốc: ' + message)
    return original
  }
}

let message
if (typeof helpers.prepareCampaignContent === 'function') {
  const prepared = await helpers.prepareCampaignContent({
    rewriteCode: __aiRewriteUsingCode,
    sourceText: vars.campaignSourceText || '',
    sourceMedia: vars.campaignSourceMedia || []
  })
  message = prepared.content
  vars.campaignContent = prepared.content
  vars.images = prepared.media
  vars.contentVariantIndex = prepared.variantIndex
} else {
  message = String(vars.campaignContent || input.campaignContent || '').trim()
  message = (await renderContentTemplate(message)).trim()
  message = (await rewriteContentForRun(message)).trim()
}

const images = (Array.isArray(vars.images) ? vars.images : Array.isArray(input.images) ? input.images : [])
  .map(item => String(item || '').trim())
  .filter(Boolean)

if (!message && images.length === 0) {
  throw new Error('Không có nội dung hoặc ảnh để đăng fanpage')
}

function graphUrl(path, params) {
  const qs = new URLSearchParams(params || {}).toString()
  return graphBaseUrl + '/' + String(path || '').replace(/^\/+/g, '') + (qs ? '?' + qs : '')
}

function asObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

function redactTokens(value) {
  if (Array.isArray(value)) return value.map(redactTokens)
  if (!value || typeof value !== 'object') return value
  const out = {}
  for (const key of Object.keys(value)) {
    if (/token/i.test(key)) continue
    out[key] = redactTokens(value[key])
  }
  return out
}

function graphErrorFromResponse(phase, response, fallbackMessage) {
  const data = asObject(response && response.data)
  const rawError = asObject(data.error)
  const rawData = typeof (response && response.data) === 'string' ? response.data : ''
  const message = String(
    rawError.message ||
    data.message ||
    fallbackMessage ||
    rawData ||
    'Facebook Graph API không trả chi tiết lỗi'
  ).trim()
  return {
    phase,
    status: Number(response && response.status || 0),
    message,
    type: rawError.type ? String(rawError.type) : undefined,
    code: rawError.code !== undefined ? rawError.code : undefined,
    error_subcode: rawError.error_subcode !== undefined ? rawError.error_subcode : undefined,
    fbtrace_id: rawError.fbtrace_id ? String(rawError.fbtrace_id) : undefined
  }
}

function graphErrorFromException(phase, error) {
  return {
    phase,
    status: 0,
    message: error && error.message ? String(error.message) : String(error || 'Lỗi gọi Facebook Graph API')
  }
}

function describeGraphError(error) {
  const parts = []
  if (error.message) parts.push(String(error.message))
  if (error.type) parts.push('type=' + error.type)
  if (error.code !== undefined) parts.push('code=' + error.code)
  if (error.error_subcode !== undefined) parts.push('subcode=' + error.error_subcode)
  if (error.fbtrace_id) parts.push('fbtrace_id=' + error.fbtrace_id)
  return parts.join(' | ') || 'Facebook Graph API lỗi'
}

function logGraphError(error) {
  const parts = ['Facebook API lỗi khi ' + error.phase + ': HTTP ' + (error.status || 'network')]
  if (error.message) parts.push('message=' + error.message)
  if (error.type) parts.push('type=' + error.type)
  if (error.code !== undefined) parts.push('code=' + error.code)
  if (error.error_subcode !== undefined) parts.push('subcode=' + error.error_subcode)
  if (error.fbtrace_id) parts.push('fbtrace_id=' + error.fbtrace_id)
  helpers.log(parts.join(' | '))
}

async function callGraph(phase, opts) {
  try {
    const raw = await page.apiCall(opts)
    // Graph có lúc trả JSON kèm content-type text/javascript (graph-video, rupload): tự đọc JSON để thấy lỗi và kết quả.
    let parsed = raw.data
    if (typeof parsed === 'string') { try { parsed = JSON.parse(parsed) } catch (e) {} }
    const response = { ...raw, data: parsed }
    const data = asObject(response.data)
    if (response.status < 200 || response.status >= 300 || data.error) {
      const graphError = graphErrorFromResponse(phase, response)
      logGraphError(graphError)
      return { ok: false, status: response.status, data: redactTokens(response.data), graphError }
    }
    return { ok: true, status: response.status, data: response.data }
  } catch (e) {
    const graphError = graphErrorFromException(phase, e)
    logGraphError(graphError)
    return { ok: false, status: 0, data: null, graphError }
  }
}

function fail(graphError, extra) {
  return {
    ok: false,
    posted: false,
    pageUid,
    pageName,
    postId: '',
    postUrl: '',
    imageCount: 0,
    error: describeGraphError(graphError),
    graphError,
    ...(extra || {})
  }
}

function postUrlFromId(postId) {
  const id = String(postId || '').trim()
  if (!id) return ''
  const parts = id.split('_').filter(Boolean)
  if (parts.length >= 2) return 'https://www.facebook.com/' + parts[0] + '/posts/' + parts[1]
  return 'https://www.facebook.com/' + id
}

// Đăng fanpage bản 04/12/2026 (docs/FANPAGE_PLAN.md bản 3): dùng lại mã Business đang có trên trang, mã lỗi "Nick không quản lý Page",
// video (tải theo phần, tải xong mới đăng, chờ Facebook xử lý tối đa 10 phút) và Reels. Ảnh đăng như cách cũ; mất mạng / Facebook lỗi tạm thời ở các bước
// trước lúc đăng bài (mở Business, lấy mã Page, tải ảnh tạm) thì thử lại rồi về hàng đợi (anh đồng ý 04/12/2026), lỗi ở bước đăng bài vẫn đóng như cũ.
// Mọi lỗi trước lúc đăng trả actionResult "chưa gửi" (operationState not_committed): bước này ghi dấu "đang gửi" trước khi block chạy.
const ACTION_CODE = 'fb_post_page'
const pageLabel = pageName || pageUid
// Facebook không chấp nhận video cho Reels (khung hình, độ phân giải, thời lượng, tốc độ khung hình).
const REELS_SPEC_CODES = [1363040, 1363127, 1363128, 1363129]
const VIDEO_EXT = /\.(3g2|3gp|avi|m2ts|m4v|mkv|mov|mp4|mpeg|mpg|ogv|webm|wmv)(?:[?#].*)?$/i
const videoPaths = images.filter(item => VIDEO_EXT.test(item))
const imagePaths = images.filter(item => !VIDEO_EXT.test(item))
const asReels = vars.pagePostAsReels === true
const maxVideoBytes = Number(vars.pageVideoMaxBytes) > 0 ? Number(vars.pageVideoMaxBytes) : 100 * 1024 * 1024
const mediaKind = videoPaths.length > 0 ? (asReels ? 'reels' : 'video') : 'image'
if (asReels && (videoPaths.length !== 1 || imagePaths.length > 0)) throw new Error('Đăng Reels lên fanpage cần đúng 1 video cho mỗi bài')
if (videoPaths.length > 1 || (videoPaths.length === 1 && imagePaths.length > 0)) {
  throw new Error('Mỗi bài đăng fanpage chỉ có nhiều ảnh hoặc đúng 1 video')
}
const graphVideoBaseUrl = String(vars.graphVideoBaseUrl || 'https://graph-video.facebook.com').replace(/\/+$/g, '')
const ruploadBaseUrl = String(vars.ruploadBaseUrl || 'https://rupload.facebook.com').replace(/\/+$/g, '')
const graphApiVersion = String(vars.graphApiVersion || 'v27.0')
const processWaitMs = Number(vars.pageVideoProcessWaitMs) > 0 ? Number(vars.pageVideoProcessWaitMs) : 10 * 60 * 1000
const pollEveryMs = Number(vars.pageVideoPollMs) > 0 ? Number(vars.pageVideoPollMs) : 10 * 1000
const retryDelays = Array.isArray(vars.pageUploadRetryMs) ? vars.pageUploadRetryMs.map(Number) : [2000, 10000, 30000]
const now = () => Date.now()

const progress = async (text) => {
  helpers.log(text)
  if (typeof helpers.campaignProgress === 'function') await helpers.campaignProgress(text)
}
const megabytes = (bytes) => {
  const mb = Math.max(0, Number(bytes) || 0) / (1024 * 1024)
  return String(mb >= 100 ? Math.round(mb) : Math.round(mb * 10) / 10).replace('.', ',')
}
const fileName = (path) => String(path || '').split(/[\\/]/).pop() || 'video'

// Kết quả theo hợp đồng actionResult: chính sách của mã quyết định data / lượt / chuỗi lỗi (migration V719).
function actionFailure(errorCode, message, operationState, extra) {
  const data = { source: 'fb_page_post_api', pageUid, mediaKind, ...(extra || {}) }
  return {
    ok: false,
    posted: false,
    pageUid,
    pageName,
    mediaKind,
    error: message,
    actionResult: {
      actionCode: ACTION_CODE,
      statusCode: ['err_network_offline', 'err_media_video_too_large', 'err_media_local_file_missing'].includes(errorCode)
        ? 'campaign_detail_error' : 'campaign_detail_failed',
      errorCode,
      inputDataId: vars.inputDataId ?? null,
      operationState,
      message,
      data
    }
  }
}

function isNetworkFailure(result) {
  return !!result && !result.ok && Number(result.status || 0) === 0
}

// Lỗi tạm thời của Facebook (HTTP 5xx, mã 1, 2, 6000, 6001): gửi lại được, hết lượt gửi lại thì data về hàng đợi như mất mạng.
function isTransientFailure(result) {
  if (!result || result.ok) return false
  return isNetworkFailure(result) || Number(result.status) >= 500 || [1, 2, 6000, 6001].includes(Number(result.graphError && result.graphError.code))
}

function graphCode(result) {
  const error = result && result.graphError ? result.graphError : {}
  return { code: Number(error.code), subcode: Number(error.error_subcode), message: String(error.message || '') }
}

function parseData(value) {
  if (typeof value !== 'string') return asObject(value)
  try { return asObject(JSON.parse(value)) } catch { return {} }
}

// Gọi lại khi mất mạng / Facebook lỗi tạm thời (HTTP 5xx, mã 1, 2, 6000, 6001); lỗi khác trả ngay.
async function callGraphRetry(phase, opts) {
  let result = null
  for (let attempt = 0; ; attempt++) {
    result = await callGraph(phase, opts)
    if (result.ok) {
      result.data = parseData(result.data)
      return result
    }
    if (!isTransientFailure(result) || attempt >= retryDelays.length || (signal && signal.aborted)) return result
    helpers.log('Thử lại ' + phase + ' sau ' + Math.round(retryDelays[attempt] / 1000) + ' giây')
    await helpers.sleep(retryDelays[attempt], signal)
  }
}

// ---- Tệp video: kiểm trước khi gọi Facebook (kiểm thử lặp 04/12/2026: video quá 100 MB phải ra CFG22 cả khi mạng lỗi, không tốn lời gọi nào).
let videoInfo = null
if (videoPaths.length === 1) {
  if (typeof page.fileInfo !== 'function') throw new Error('Bản app chưa hỗ trợ đăng video lên fanpage, hãy cập nhật app')
  videoInfo = await page.fileInfo(videoPaths[0])
  const name = fileName(videoPaths[0])
  if (!videoInfo || !videoInfo.exists) {
    return actionFailure('err_media_local_file_missing', 'Video "' + name + '" không còn trên máy', 'not_committed', { stage: 'file_check' })
  }
  const size = Number(videoInfo.size) || 0
  if (size > maxVideoBytes) {
    return actionFailure('err_media_video_too_large', 'Video "' + name + '" nặng ' + megabytes(size) + ' MB. Video đăng fanpage tối đa 100 MB.',
      'not_committed', { stage: 'size_check', videoSizeBytes: size })
  }
  if (size <= 0) {
    return actionFailure('err_fb_page_video_failed', 'Video "' + name + '" là tệp rỗng, Facebook không nhận', 'not_committed',
      { stage: 'size_check', videoSizeBytes: 0 })
  }
}

// Ảnh / chỉ chữ: mất mạng hoặc Facebook lỗi tạm thời trước bước đăng bài (chưa có bài nào; ảnh tải lên là ảnh tạm, chưa công bố) → data về hàng đợi.
// 90 ngày tới 04/12/2026: 10 lượt như vậy bị đóng "thất bại" (mở Business 2, lấy mã Page 2, tải ảnh 6), Page bị mất, 8 lượt tính lượt.
function postRetryLater(result, stage) {
  const { code } = graphCode(result)
  return actionFailure('err_network_offline', isNetworkFailure(result)
    ? 'Đăng bài lên Page "' + pageLabel + '" bị gián đoạn vì mất mạng. Chưa đăng, Page này chạy lại sau.'
    : 'Facebook đang lỗi tạm thời khi nhận bài ở Page "' + pageLabel + '". Chưa đăng, Page này chạy lại sau.',
  'not_committed', { stage, graphCode: Number.isFinite(code) ? code : undefined, httpStatus: Number(result && result.status) || undefined })
}

// ---- Mã Business: dùng lại trang Business đang mở (Page trước của cùng nick), không có mới mở lại trang và chờ 4 giây.
async function readBusinessToken() {
  return await page.evaluate(`
  const sources = [];
  function add(value) {
    if (typeof value === 'string' && value) sources.push(value);
  }
  try { add(document.body ? document.body.innerHTML : ''); } catch (e) {}
  try { add(document.documentElement ? document.documentElement.innerHTML : ''); } catch (e) {}
  try {
    for (const script of Array.from(document.scripts || [])) {
      add(script.textContent || script.innerText || '');
    }
  } catch (e) {}
  for (const source of sources) {
    const match = source.match(/EAAG[A-Za-z0-9_\\-]{20,}/);
    if (match && match[0]) return match[0];
  }
  const body = sources.join(' ');
  const legacy = body.match(/EAAG(.*?)"/);
  return legacy && legacy[1] ? 'EAAG' + legacy[1] : '';
`)
}

// Mở trang Business lỗi mạng (vd "ERR_FAILED (-2) loading …"): chưa đăng gì, data về hàng đợi. Lỗi khác (trang ngầm mất, bị huỷ) ném như cũ.
let businessOpenFailure = null
async function openBusinessAndReadToken() {
  helpers.log('Mở Business/Facebook để lấy phiên đăng nhập')
  try {
    await page.navigate(businessUrl)
  } catch (error) {
    const text = String((error && error.message) || error || '')
    if ((signal && signal.aborted) || !/\bERR_[A-Z_]+\b|\(-\d+\) loading/.test(text)) throw error
    businessOpenFailure = actionFailure('err_network_offline',
      'Không mở được trang Facebook Business vì mất mạng. Chưa đăng lên Page "' + pageLabel + '", Page này chạy lại sau.', 'not_committed',
      { stage: 'business', navigateError: text.slice(0, 160) })
    return ''
  }
  await helpers.sleep(4000, signal)
  helpers.log('Đang lấy user access token từ session Business')
  return String(await readBusinessToken() || '')
}

let currentUrl = ''
try { currentUrl = String(page.getURL() || '') } catch (e) {}
let userAccessToken = ''
let tokenReused = false
if (/^https:\/\/business\.facebook\.com\//i.test(currentUrl)) {
  try { userAccessToken = String(await readBusinessToken() || '') } catch (e) { userAccessToken = '' }
  tokenReused = !!userAccessToken
  if (tokenReused) helpers.log('Dùng lại mã Business trên trang đang mở')
}
if (!userAccessToken) userAccessToken = await openBusinessAndReadToken()
if (businessOpenFailure) return businessOpenFailure

if (!userAccessToken) {
  throw new Error('Facebook đang yêu cầu nhập mã xác minh cho tài khoản này. Bấm chuột phải vào tài khoản, chọn "Kiểm tra nhập mã xác minh Fanpage", nhập mã rồi chạy lại chiến dịch.')
}
helpers.log('Đã lấy user token từ session hiện tại')

const cookieHeader = await page.getCookieHeader('https://graph.facebook.com/')
const graphHeaders = {
  Accept: 'application/json',
  ...(cookieHeader ? { Cookie: cookieHeader } : {})
}

helpers.log('Đang lấy page access token cho fanpage ' + pageLabel)
// Lỗi tạm thời khi lấy mã Page thì gửi lại, vẫn lỗi thì data về hàng đợi (chưa đăng gì).
const requestPageToken = () => callGraphRetry('lấy page token', {
  url: graphUrl(pageUid, { fields: 'access_token', access_token: userAccessToken }),
  method: 'GET',
  headers: graphHeaders,
  timeout: 30000
})
let pageTokenResponse = await requestPageToken()
if (!pageTokenResponse.ok && tokenReused && graphCode(pageTokenResponse).code === 190) {
  // Mã trên trang đang mở đã hết hạn: mở lại trang Business lấy mã mới, thử một lần.
  userAccessToken = await openBusinessAndReadToken()
  if (businessOpenFailure) return businessOpenFailure
  if (!userAccessToken) {
    throw new Error('Facebook đang yêu cầu nhập mã xác minh cho tài khoản này. Bấm chuột phải vào tài khoản, chọn "Kiểm tra nhập mã xác minh Fanpage", nhập mã rồi chạy lại chiến dịch.')
  }
  pageTokenResponse = await requestPageToken()
}
const notManaged = () => actionFailure('err_fb_page_not_managed', 'Nick này không quản lý Page "' + pageLabel + '"', 'not_committed',
  { stage: 'page_token' })
if (!pageTokenResponse.ok) {
  const { code, subcode } = graphCode(pageTokenResponse)
  // (#100) subcode 33: "Object with ID … does not exist, cannot be loaded due to missing permissions" = nick không có quyền với Page này.
  if (code === 100 && subcode === 33) return notManaged()
  if (isTransientFailure(pageTokenResponse)) return videoInfo ? uploadFailure(pageTokenResponse, 'page_token') : postRetryLater(pageTokenResponse, 'page_token')
  return fail(pageTokenResponse.graphError, { graphResponse: redactTokens(pageTokenResponse.data) })
}

const pageTokenData = asObject(pageTokenResponse.data)
const pageAccessToken = String(pageTokenData.access_token || '').trim()
// Facebook trả thông tin Page mà không kèm access_token khi nick không quản lý Page (90 ngày tới 04/12/2026: 31 dòng data).
if (!pageAccessToken) return notManaged()
helpers.log('Đã lấy page token, chuẩn bị đăng bài')

// ---------------------------------------------------------------- Video / Reels
async function pollVideoStatus(videoId, startedAt) {
  const deadline = startedAt + processWaitMs
  let last = null
  while (true) {
    const statusResponse = await callGraph('kiểm tra xử lý video', {
      url: graphUrl(videoId, { fields: 'status,permalink_url', access_token: pageAccessToken }),
      method: 'GET',
      headers: graphHeaders,
      timeout: 30000
    })
    if (statusResponse.ok) {
      const data = parseData(statusResponse.data)
      const status = asObject(data.status)
      const processing = asObject(status.processing_phase)
      const publishing = asObject(status.publishing_phase)
      const uploading = asObject(status.uploading_phase)
      last = { videoStatus: String(status.video_status || ''), processing: String(processing.status || ''),
        publishing: String(publishing.status || ''), publishStatus: String(publishing.publish_status || '') }
      const errorText = [processing, publishing, uploading]
        .map(phase => asObject(phase.error).message || (Array.isArray(phase.errors) && phase.errors[0] && phase.errors[0].message) || '')
        .find(Boolean)
      if (last.videoStatus === 'error' || last.videoStatus === 'upload_failed' || last.videoStatus === 'expired'
        || processing.status === 'error' || publishing.status === 'error' || uploading.status === 'error') {
        return { state: 'error', message: String(errorText || 'Facebook báo video lỗi khi xử lý'), last }
      }
      if (last.publishStatus === 'published' || (publishing.status === 'complete' && last.videoStatus === 'ready')) {
        const permalink = String(data.permalink_url || '').trim()
        return { state: 'published', permalink, last }
      }
    }
    if (now() + pollEveryMs > deadline) return { state: 'processing', last }
    await helpers.sleep(pollEveryMs, signal)
  }
}

function videoPostUrl(videoId, permalink) {
  if (permalink) return /^https?:\/\//i.test(permalink) ? permalink : 'https://www.facebook.com' + (permalink.startsWith('/') ? '' : '/') + permalink
  return asReels ? 'https://www.facebook.com/reel/' + videoId : 'https://www.facebook.com/' + videoId
}

// Facebook không chấp nhận video cho Reels: REELS_SPEC_CODES (đầu block).
function reelsSpecMessage(code) {
  if (code === 1363040) return 'Reels chưa đúng quy cách: khung hình phải từ 16:9 tới 9:16'
  if (code === 1363127) return 'Reels chưa đúng quy cách: video phải tối thiểu 540×960'
  if (code === 1363128) return 'Reels chưa đúng quy cách: video phải dài 3–90 giây'
  return 'Reels chưa đúng quy cách: tốc độ khung hình phải 24–60 hình / giây'
}
// Page đã đăng đủ 30 Reels qua API trong 24 giờ (Facebook ghi giới hạn này, chưa ghi mã lỗi; nhận theo câu, thử thật T1f).
function isReelsDailyLimit(result) {
  const { code, message } = graphCode(result)
  return asReels && ([4, 17, 32, 613].includes(code) || /(reels?).*(limit|giới hạn)|(limit|giới hạn).*(reels?)|\b30\b.*24/i.test(message))
}

async function uploadFailure(result, stage) {
  if (isNetworkFailure(result)) {
    return actionFailure('err_network_offline', 'Tải video lên Page "' + pageLabel + '" bị gián đoạn vì mất mạng. Chưa đăng, Page này chạy lại sau.',
      'not_committed', { stage })
  }
  const { code } = graphCode(result)
  if (isTransientFailure(result) && !(asReels && REELS_SPEC_CODES.includes(code))) {
    return actionFailure('err_network_offline', 'Facebook đang lỗi tạm thời khi nhận video ở Page "' + pageLabel + '". Chưa đăng, Page này chạy lại sau.',
      'not_committed', { stage, graphCode: Number.isFinite(code) ? code : undefined, httpStatus: Number(result.status) || undefined })
  }
  if (asReels && REELS_SPEC_CODES.includes(code)) {
    return actionFailure('err_fb_page_reels_invalid', reelsSpecMessage(code), 'not_committed', { stage, graphCode: code })
  }
  if (isReelsDailyLimit(result)) {
    return actionFailure('err_fb_page_reels_daily_limit', 'Page "' + pageLabel + '" đã đăng đủ 30 Reels trong 24 giờ, sẽ đăng lại sau',
      'not_committed', { stage, graphCode: Number.isFinite(code) ? code : undefined })
  }
  const detail = result && result.graphError ? describeGraphError(result.graphError) : 'Facebook không trả chi tiết lỗi'
  return actionFailure('err_fb_page_video_failed', 'Facebook không nhận video ở Page "' + pageLabel + '": ' + detail, 'not_committed',
    { stage, graphCode: Number.isFinite(code) ? code : undefined })
}

async function postVideo(videoPath, info) {
  const name = fileName(videoPath)
  const size = Number(info.size) || 0
  const sizeLabel = megabytes(size)
  let videoId = ''
  let reported = 0
  const reportUpload = async (sent) => {
    const percent = size > 0 ? Math.floor((sent / size) * 100) : 100
    const step = Math.min(100, Math.floor(percent / 25) * 25)
    if (step <= reported) return
    reported = step
    await progress('⏳ Đang tải video lên Page "' + pageLabel + '": ' + step + '% (' + megabytes(sent) + '/' + sizeLabel + ' MB)')
  }

  if (asReels) {
    // Reels: start → tải cả tệp lên rupload (mất mạng thì hỏi Facebook đã nhận tới đâu rồi gửi tiếp) → finish.
    const start = await callGraphRetry('bắt đầu tải Reels', {
      url: graphUrl(pageUid + '/video_reels'),
      method: 'POST', headers: graphHeaders, bodyType: 'form', body: { upload_phase: 'start', access_token: pageAccessToken }, timeout: 60000
    })
    if (!start.ok) return uploadFailure(start, 'reels_start')
    videoId = String(start.data.video_id || '').trim()
    if (!videoId) return uploadFailure({ ok: false, status: 200, graphError: { message: 'Facebook không trả video_id khi bắt đầu tải Reels' } }, 'reels_start')
    const uploadUrl = String(start.data.upload_url || '').trim() || (ruploadBaseUrl + '/video-upload/' + graphApiVersion + '/' + videoId)
    await progress('⏳ Đang tải video lên Page "' + pageLabel + '": 0% (0/' + sizeLabel + ' MB)')
    let offset = 0
    for (let attempt = 0; ; attempt++) {
      const timeout = Math.max(120000, Math.ceil((size - offset) / (64 * 1024)) * 1000)
      const sent = await callGraph('tải Reels', {
        url: uploadUrl, method: 'POST',
        headers: { ...graphHeaders, Authorization: 'OAuth ' + pageAccessToken, offset: String(offset), file_size: String(size) },
        bodyType: 'binary', file: { path: videoPath, offset, length: size - offset, contentType: info.contentType || 'video/mp4' }, timeout
      })
      if (sent.ok) break
      if (attempt >= retryDelays.length || (signal && signal.aborted) || !(isNetworkFailure(sent) || Number(sent.status) >= 500)) {
        return uploadFailure(sent, 'reels_upload')
      }
      await helpers.sleep(retryDelays[attempt], signal)
      const status = await callGraph('kiểm tra phần đã tải Reels', {
        url: graphUrl(videoId, { fields: 'status', access_token: pageAccessToken }), method: 'GET', headers: graphHeaders, timeout: 30000
      })
      const uploading = asObject(asObject(parseData(status.data).status).uploading_phase)
      const received = Number(uploading.bytes_transferred ?? uploading.bytes_transfered)
      if (status.ok && Number.isFinite(received) && received >= 0 && received <= size) offset = received
    }
    await reportUpload(size)
    await progress('⏳ Facebook đang xử lý video ở Page "' + pageLabel + '"')
    const finish = await callGraph('đăng Reels', {
      url: graphUrl(pageUid + '/video_reels'), method: 'POST', headers: graphHeaders, bodyType: 'form',
      body: { upload_phase: 'finish', video_id: videoId, video_state: 'PUBLISHED', ...(message ? { description: message } : {}), access_token: pageAccessToken },
      timeout: 60000
    })
    if (!finish.ok) {
      const { code } = graphCode(finish)
      if (!isNetworkFailure(finish) && (REELS_SPEC_CODES.includes(code) || isReelsDailyLimit(finish))) return uploadFailure(finish, 'reels_finish')
      return fail(finish.graphError, { mediaKind, videoId, graphResponse: redactTokens(finish.data) })
    }
  } else {
    // Video thường: tải theo phần ở graph-video (Facebook chỉ định từng đoạn), tải xong mới đăng (finish = mốc đã đăng).
    const videoUrl = graphVideoBaseUrl + '/' + pageUid + '/videos'
    const start = await callGraphRetry('bắt đầu tải video', {
      url: videoUrl, method: 'POST', headers: graphHeaders, bodyType: 'form',
      body: { upload_phase: 'start', file_size: String(size), access_token: pageAccessToken }, timeout: 60000
    })
    if (!start.ok) return uploadFailure(start, 'video_start')
    const sessionId = String(start.data.upload_session_id || '').trim()
    videoId = String(start.data.video_id || '').trim()
    // Đoạn Facebook chỉ định phải nằm trong tệp và tiến dần; đoạn sai thì báo Facebook không nhận video (không đọc tệp ngoài khoảng, không
    // coi là mất mạng). Đoạn vượt cuối tệp thì cắt tới cuối tệp.
    const badRange = (s, e) => !Number.isFinite(s) || !Number.isFinite(e) || s < 0 || s > size || e < s
    let startOffset = Number(start.data.start_offset)
    let endOffset = Number(start.data.end_offset)
    if (!sessionId || badRange(startOffset, endOffset)) {
      return uploadFailure({ ok: false, status: 200, graphError: { message: 'Facebook không trả phiên tải video' } }, 'video_start')
    }
    endOffset = Math.min(endOffset, size)
    await progress('⏳ Đang tải video lên Page "' + pageLabel + '": 0% (0/' + sizeLabel + ' MB)')
    while (startOffset < endOffset) {
      const length = endOffset - startOffset
      const chunk = await callGraphRetry('tải video', {
        url: videoUrl, method: 'POST', headers: graphHeaders, bodyType: 'multipart',
        body: { upload_phase: 'transfer', upload_session_id: sessionId, start_offset: String(startOffset), access_token: pageAccessToken },
        files: [{ field: 'video_file_chunk', path: videoPath, offset: startOffset, length, filename: name, contentType: 'application/octet-stream' }],
        timeout: Math.max(120000, Math.ceil(length / (64 * 1024)) * 1000)
      })
      if (!chunk.ok) return uploadFailure(chunk, 'video_transfer')
      const nextStart = Number(chunk.data.start_offset)
      const nextEnd = Number(chunk.data.end_offset)
      if (badRange(nextStart, nextEnd) || nextStart <= startOffset) {
        return uploadFailure({ ok: false, status: 200, graphError: { message: 'Facebook trả đoạn tải video không hợp lệ' } }, 'video_transfer')
      }
      startOffset = nextStart
      endOffset = Math.min(nextEnd, size)
      await reportUpload(startOffset)
    }
    if (startOffset < size) {
      return uploadFailure({ ok: false, status: 200, graphError: { message: 'Facebook dừng nhận video khi chưa tải xong' } }, 'video_transfer')
    }
    await reportUpload(size)
    await progress('⏳ Facebook đang xử lý video ở Page "' + pageLabel + '"')
    const finish = await callGraph('đăng video', {
      url: videoUrl, method: 'POST', headers: graphHeaders, bodyType: 'form',
      body: { upload_phase: 'finish', upload_session_id: sessionId, published: 'true', ...(message ? { description: message } : {}),
        access_token: pageAccessToken },
      timeout: 60000
    })
    if (!finish.ok) return fail(finish.graphError, { mediaKind, videoId, graphResponse: redactTokens(finish.data) })
    const finishData = parseData(finish.data)
    if (!videoId) videoId = String(finishData.video_id || finishData.id || '').trim()
    if (!videoId) {
      return { ok: true, posted: true, pageUid, pageName, postId: '', postUrl: '', imageCount: 0, mediaKind, videoProcessing: true,
        videoSizeBytes: size, graphResponse: redactTokens(finishData) }
    }
  }

  // Đã đăng (finish): chờ Facebook xử lý tối đa 10 phút (anh chốt 04/12).
  const startedAt = now()
  const result = await pollVideoStatus(videoId, startedAt)
  const processingSeconds = Math.round((now() - startedAt) / 1000)
  if (result.state === 'error') {
    return actionFailure('err_fb_page_video_failed', 'Facebook không xử lý được video ở Page "' + pageLabel + '": ' + result.message, 'committed',
      { stage: 'processing', videoId, videoSizeBytes: size, processingSeconds })
  }
  if (result.state === 'processing') {
    return { ok: true, posted: true, pageUid, pageName, postId: '', postUrl: '', imageCount: 0, mediaKind, videoId, videoProcessing: true,
      videoSizeBytes: size, processingSeconds, videoStatus: result.last }
  }
  const postUrl = videoPostUrl(videoId, result.permalink)
  helpers.log('Đăng ' + (asReels ? 'Reels' : 'video') + ' fanpage thành công: ' + videoId)
  return { ok: true, posted: true, pageUid, pageName, postId: videoId, postUrl, imageCount: 0, mediaKind, videoId, videoProcessing: false,
    videoSizeBytes: size, processingSeconds }
}

if (videoPaths.length === 1) return await postVideo(videoPaths[0], videoInfo)

// ---------------------------------------------------------------- Ảnh (như cũ)
const mediaFbids = []
for (let i = 0; i < images.length; i++) {
  const imagePath = images[i]
  const phase = 'upload ảnh ' + (i + 1) + '/' + images.length
  helpers.log('Đang ' + phase + ' lên fanpage')
  const uploadResponse = await callGraphRetry(phase, {
    url: graphUrl(pageUid + '/photos'),
    method: 'POST',
    headers: graphHeaders,
    bodyType: 'multipart',
    body: {
      access_token: pageAccessToken,
      published: 'false',
      temporary: 'true'
    },
    files: [{ field: 'source', path: imagePath }],
    timeout: 120000
  })
  if (!uploadResponse.ok) {
    if (isTransientFailure(uploadResponse)) return postRetryLater(uploadResponse, 'photo_upload')
    return fail(uploadResponse.graphError, {
      imageCount: mediaFbids.length,
      graphResponse: redactTokens(uploadResponse.data)
    })
  }
  const photoId = String(asObject(uploadResponse.data).id || '').trim()
  if (!photoId) {
    const graphError = {
      phase,
      status: Number(uploadResponse.status || 200),
      message: 'Facebook không trả photo_id sau khi upload ảnh'
    }
    logGraphError(graphError)
    return fail(graphError, { imageCount: mediaFbids.length, graphResponse: redactTokens(uploadResponse.data) })
  }
  mediaFbids.push(photoId)
}

helpers.log('Đang đăng bài lên fanpage ' + (pageName || pageUid))
const feedBody = {
  access_token: pageAccessToken,
  published: 'true'
}
if (message) feedBody.message = message
for (let i = 0; i < mediaFbids.length; i++) {
  feedBody['attached_media[' + i + ']'] = JSON.stringify({ media_fbid: mediaFbids[i] })
}

const feedResponse = await callGraph('đăng feed', {
  url: graphUrl(pageUid + '/feed'),
  method: 'POST',
  headers: graphHeaders,
  bodyType: 'form',
  body: feedBody,
  timeout: 60000
})
if (!feedResponse.ok) {
  return fail(feedResponse.graphError, {
    imageCount: mediaFbids.length,
    graphResponse: redactTokens(feedResponse.data)
  })
}

const postId = String(asObject(feedResponse.data).id || '').trim()
if (!postId) {
  const graphError = {
    phase: 'đăng feed',
    status: Number(feedResponse.status || 200),
    message: 'Facebook không trả id bài viết sau khi đăng feed'
  }
  logGraphError(graphError)
  return fail(graphError, { imageCount: mediaFbids.length, graphResponse: redactTokens(feedResponse.data) })
}

const postUrl = postUrlFromId(postId)
helpers.log('Đăng bài fanpage thành công: ' + postId)

return {
  ok: true,
  posted: true,
  pageUid,
  pageName,
  postId,
  postUrl,
  imageCount: mediaFbids.length,
  graphResponse: redactTokens(feedResponse.data)
}$v719$, updated_at = now()
 WHERE id = 2878 AND md5(code) = 'e8e2097457b5ca0fe6c6a21ab25c8c87';
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = '8b12083efbff2bfc4f9a7375c8316e6d', updated_at = now()
 WHERE id = 18 AND block_id = 2878 AND reviewed_code_md5 = 'e8e2097457b5ca0fe6c6a21ab25c8c87';

INSERT INTO public.auto_error (error_type, error_code, error_name, error_desc, noti_running_process, noti_campaign,
  disable_action_codes, counts_toward_limit, counts_toward_bad_target, disable_action_mode, zalo_error_codes, zalo_action_codes,
  is_active, is_delete, public_code, error_class, customer_title, customer_help, detail_mode, update_status_campaign)
VALUES
  ('engine v2', 'err_fb_page_not_managed', 'Nick không quản lý Page này', 'V719 (engine v2): Đăng fanpage: Facebook không cho nick này lấy mã của Page (Page không thuộc nick, hoặc nick mất quyền quản lý).', NULL, NULL, '{}', false, false, 'fixed_minutes',
   '{}', '{}', true, false, 'FB58', 'target_permanent', 'Nick không quản lý Page này', 'Chạy Page này bằng nick quản lý nó.', 'inherit', NULL),
  ('engine v2', 'err_fb_page_video_failed', 'Facebook không nhận video', 'V719 (engine v2): Đăng fanpage: Facebook từ chối video khi tải lên hoặc báo lỗi khi xử lý video (vd độ phân giải thấp).', NULL, NULL, '{}', false, false, 'fixed_minutes',
   '{}', '{}', true, false, 'FB59', 'target_permanent', 'Facebook không nhận video', NULL, 'inherit', NULL),
  ('engine v2', 'err_fb_page_reels_invalid', 'Video chưa đúng quy cách Reels', 'V719 (engine v2): Đăng fanpage dạng Reels: Facebook từ chối video (mã 1363040 / 1363127 / 1363128 / 1363129).', NULL, NULL, '{}', false, false, 'fixed_minutes',
   '{}', '{}', true, false, 'FB60', 'content_config', 'Video chưa đúng quy cách Reels', 'Reels cần video dài 3–90 giây, tối thiểu 540×960, khung hình từ 16:9 tới 9:16.', 'inherit', NULL),
  ('engine v2', 'err_fb_page_reels_daily_limit', 'Page đã đăng đủ 30 Reels trong 24 giờ', 'V719 (engine v2): Đăng fanpage dạng Reels: Facebook cho mỗi Page đăng tối đa 30 Reels qua API trong 24 giờ.', NULL, NULL, '{}', false, false, 'fixed_minutes',
   '{}', '{}', true, false, 'FB61', 'quota', 'Page đã đăng đủ 30 Reels trong 24 giờ', NULL, 'inherit', NULL),
  ('engine v2', 'err_media_video_too_large', 'Video đăng fanpage nặng hơn 100 MB', 'V719 (engine v2): Đăng fanpage: video trên máy nặng hơn 100 MB lúc chạy (tệp bị thay sau khi chọn).', NULL, 'Video đăng fanpage nặng hơn 100 MB (CFG22). Mở chiến dịch, chọn video tối đa 100 MB rồi bấm Tiếp tục chiến dịch.', '{}', false, false, 'fixed_minutes',
   '{}', '{}', true, false, 'CFG22', 'content_config', 'Video đăng fanpage nặng hơn 100 MB', 'Mở chiến dịch, chọn video tối đa 100 MB rồi bấm Tiếp tục chiến dịch.', NULL, 'tạm dừng');

INSERT INTO public.auto_outcome_policies (error_code, action_code, campaign_action_id, detail_mode, detail_status_id, log_template, campaign_note_template, quota_effect, target_streak_effect, streak_threshold, target_effect, requeue_after_minutes, remaining_steps, lock_action_codes, lock_mode, run_effect, pace_mode, campaign_effect, account_effect, login_effect, description, source) VALUES
  ('err_fb_page_not_managed', 'fb_post_page', NULL, 'write', 21, '{message}', NULL, 'no_count', 'ignore', NULL, 'complete', NULL, 'continue', ARRAY[]::text[], 'fixed_minutes', 'continue', 'full', 'none', 'none', 'none', '[anh chốt 04/12] FB58 đăng fanpage: thất bại, không tính lượt, không cộng chuỗi data lỗi, chạy tiếp Page khác.', 'v719'),
  ('err_fb_page_video_failed', 'fb_post_page', NULL, 'write', 21, '{message}', NULL, 'no_count', 'ignore', NULL, 'complete', NULL, 'continue', ARRAY[]::text[], 'fixed_minutes', 'continue', 'full', 'none', 'none', 'none', '[anh chốt 04/12] FB59 đăng fanpage: thất bại, không tính lượt, không cộng chuỗi data lỗi, chạy tiếp Page khác.', 'v719'),
  ('err_fb_page_reels_invalid', 'fb_post_page', NULL, 'write', 21, '{message}', NULL, 'no_count', 'ignore', NULL, 'complete', NULL, 'continue', ARRAY[]::text[], 'fixed_minutes', 'continue', 'full', 'none', 'none', 'none', '[anh chốt 04/12] FB60 đăng fanpage: thất bại, không tính lượt, không cộng chuỗi data lỗi, chạy tiếp Page khác.', 'v719'),
  ('err_fb_page_reels_daily_limit', 'fb_post_page', NULL, 'suppress', 21, '{message}', NULL, 'no_count', 'ignore', NULL, 'requeue_after', 1440, 'skip', ARRAY[]::text[], 'fixed_minutes', 'continue', 'none', 'none', 'none', 'none', '[anh chốt 04/12 câu 11.2.2] FB61: hẹn data lại sau 24 giờ, không tính lượt, không cộng chuỗi, chạy tiếp Page khác.', 'v719'),
  ('err_media_video_too_large', 'fb_post_page', NULL, 'suppress', 21, '{message}', 'Video đăng fanpage nặng hơn 100 MB (CFG22). Mở chiến dịch, chọn video tối đa 100 MB rồi bấm Tiếp tục chiến dịch.', 'no_count', 'ignore', NULL, 'requeue', NULL, 'continue', ARRAY[]::text[], 'fixed_minutes', 'end_unit', 'full', 'pause', 'none', 'none', '[anh chốt 04/12] CFG22 đăng fanpage: như CFG20 (tạm dừng chiến dịch, data giữ lại, không tính lượt, không cộng chuỗi).', 'v719');

-- Mã đúng thiết kế: bộ kiểm lỗi Facebook không mở ca "mã chưa có kết luận" cho các mã này (vẫn báo khi tăng bất thường).
UPDATE public.auto_system_settings
   SET value = jsonb_set(value::jsonb, '{knownCodes}', (value::jsonb -> 'knownCodes') || '["err_fb_page_not_managed","err_fb_page_video_failed","err_fb_page_reels_invalid","err_fb_page_reels_daily_limit","err_media_video_too_large"]'::jsonb)::text, updated_at = now()
 WHERE key = 'engine.error_watch' AND jsonb_typeof(value::jsonb -> 'knownCodes') = 'array'
   AND NOT ((value::jsonb -> 'knownCodes') ?| ARRAY['err_fb_page_not_managed', 'err_fb_page_video_failed', 'err_fb_page_reels_invalid', 'err_fb_page_reels_daily_limit', 'err_media_video_too_large']);

DO $post$
DECLARE v_p jsonb; v_text text; v_n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2878 AND md5(code) = '8b12083efbff2bfc4f9a7375c8316e6d') THEN
    RAISE EXCEPTION 'V719 postflight: code block 2878 không ra đúng bản mong đợi (md5 8b12083efbff2bfc4f9a7375c8316e6d)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2669 AND md5(code) = 'e8e2097457b5ca0fe6c6a21ab25c8c87') THEN
    RAISE EXCEPTION 'V719 postflight: block bộ cũ 2669 bị đổi';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = 2878 AND reviewed_code_md5 IS DISTINCT FROM '8b12083efbff2bfc4f9a7375c8316e6d') THEN
    RAISE EXCEPTION 'V719 postflight: danh mục bước của block 2878 chưa ghi md5 mới';
  END IF;
  SELECT count(*) INTO v_n FROM public.auto_outcome_policies WHERE source = 'v719' AND is_active AND NOT is_delete;
  IF v_n <> 5 THEN RAISE EXCEPTION 'V719 postflight: % dòng chính sách mới, cần 5', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.auto_error WHERE is_active AND NOT is_delete AND error_code IN ('err_fb_page_not_managed', 'err_fb_page_video_failed', 'err_fb_page_reels_invalid', 'err_fb_page_reels_daily_limit', 'err_media_video_too_large');
  IF v_n <> 5 THEN RAISE EXCEPTION 'V719 postflight: % mã mới, cần 5', v_n; END IF;
  -- Cột của bộ chạy cũ: FB58–FB61 "thất bại" không tính lượt, không cộng chuỗi; CFG22 tạm dừng chiến dịch.
  SELECT count(*) INTO v_n FROM public.auto_error e WHERE e.is_active AND NOT e.is_delete AND NOT e.counts_toward_limit AND NOT e.counts_toward_bad_target
    AND e.input_effect IS NULL AND e.detail_status IS NULL AND e.detail_status_id IS NULL AND (
      (e.error_code = 'err_fb_page_not_managed' AND e.detail_mode IS NOT DISTINCT FROM 'inherit' AND e.update_status_campaign IS NOT DISTINCT FROM NULL AND e.noti_campaign IS NOT DISTINCT FROM NULL) OR
      (e.error_code = 'err_fb_page_video_failed' AND e.detail_mode IS NOT DISTINCT FROM 'inherit' AND e.update_status_campaign IS NOT DISTINCT FROM NULL AND e.noti_campaign IS NOT DISTINCT FROM NULL) OR
      (e.error_code = 'err_fb_page_reels_invalid' AND e.detail_mode IS NOT DISTINCT FROM 'inherit' AND e.update_status_campaign IS NOT DISTINCT FROM NULL AND e.noti_campaign IS NOT DISTINCT FROM NULL) OR
      (e.error_code = 'err_fb_page_reels_daily_limit' AND e.detail_mode IS NOT DISTINCT FROM 'inherit' AND e.update_status_campaign IS NOT DISTINCT FROM NULL AND e.noti_campaign IS NOT DISTINCT FROM NULL) OR
      (e.error_code = 'err_media_video_too_large' AND e.detail_mode IS NOT DISTINCT FROM NULL AND e.update_status_campaign IS NOT DISTINCT FROM 'tạm dừng' AND e.noti_campaign IS NOT DISTINCT FROM 'Video đăng fanpage nặng hơn 100 MB (CFG22). Mở chiến dịch, chọn video tối đa 100 MB rồi bấm Tiếp tục chiến dịch.'));
  IF v_n <> 5 THEN RAISE EXCEPTION 'V719 postflight: cột bộ chạy cũ của mã mới sai (% / 5 dòng đúng)', v_n; END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_not_managed', NULL, 'fb_post_page', 'facebook_page_post', 'desktop', 'before_send');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete' OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count' OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore' OR v_p->>'campaign_effect' IS DISTINCT FROM 'none' OR v_p->>'run_effect' IS DISTINCT FROM 'continue' OR v_p->>'detail_mode' IS DISTINCT FROM 'write' OR v_p->>'detail_status_id' IS DISTINCT FROM '21' OR v_p->>'requeue_after_minutes' IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'V719 postflight: chính sách FB58 (%) ra %', 'before_send', v_p; END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_not_managed', NULL, 'fb_post_page', 'facebook_page_post', 'desktop', 'in_flight');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete' OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count' OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore' OR v_p->>'campaign_effect' IS DISTINCT FROM 'none' OR v_p->>'run_effect' IS DISTINCT FROM 'continue' OR v_p->>'detail_mode' IS DISTINCT FROM 'write' OR v_p->>'detail_status_id' IS DISTINCT FROM '21' OR v_p->>'requeue_after_minutes' IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'V719 postflight: chính sách FB58 (%) ra %', 'in_flight', v_p; END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_not_managed', NULL, 'fb_post_page', 'facebook_page_post', 'desktop', 'after_send');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete' OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count' OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore' OR v_p->>'campaign_effect' IS DISTINCT FROM 'none' OR v_p->>'run_effect' IS DISTINCT FROM 'continue' OR v_p->>'detail_mode' IS DISTINCT FROM 'write' OR v_p->>'detail_status_id' IS DISTINCT FROM '21' OR v_p->>'requeue_after_minutes' IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'V719 postflight: chính sách FB58 (%) ra %', 'after_send', v_p; END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_video_failed', NULL, 'fb_post_page', 'facebook_page_post', 'desktop', 'before_send');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete' OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count' OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore' OR v_p->>'campaign_effect' IS DISTINCT FROM 'none' OR v_p->>'run_effect' IS DISTINCT FROM 'continue' OR v_p->>'detail_mode' IS DISTINCT FROM 'write' OR v_p->>'detail_status_id' IS DISTINCT FROM '21' OR v_p->>'requeue_after_minutes' IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'V719 postflight: chính sách FB59 (%) ra %', 'before_send', v_p; END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_video_failed', NULL, 'fb_post_page', 'facebook_page_post', 'desktop', 'in_flight');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete' OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count' OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore' OR v_p->>'campaign_effect' IS DISTINCT FROM 'none' OR v_p->>'run_effect' IS DISTINCT FROM 'continue' OR v_p->>'detail_mode' IS DISTINCT FROM 'write' OR v_p->>'detail_status_id' IS DISTINCT FROM '21' OR v_p->>'requeue_after_minutes' IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'V719 postflight: chính sách FB59 (%) ra %', 'in_flight', v_p; END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_video_failed', NULL, 'fb_post_page', 'facebook_page_post', 'desktop', 'after_send');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete' OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count' OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore' OR v_p->>'campaign_effect' IS DISTINCT FROM 'none' OR v_p->>'run_effect' IS DISTINCT FROM 'continue' OR v_p->>'detail_mode' IS DISTINCT FROM 'write' OR v_p->>'detail_status_id' IS DISTINCT FROM '21' OR v_p->>'requeue_after_minutes' IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'V719 postflight: chính sách FB59 (%) ra %', 'after_send', v_p; END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_reels_invalid', NULL, 'fb_post_page', 'facebook_page_post', 'desktop', 'before_send');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete' OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count' OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore' OR v_p->>'campaign_effect' IS DISTINCT FROM 'none' OR v_p->>'run_effect' IS DISTINCT FROM 'continue' OR v_p->>'detail_mode' IS DISTINCT FROM 'write' OR v_p->>'detail_status_id' IS DISTINCT FROM '21' OR v_p->>'requeue_after_minutes' IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'V719 postflight: chính sách FB60 (%) ra %', 'before_send', v_p; END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_reels_invalid', NULL, 'fb_post_page', 'facebook_page_post', 'desktop', 'in_flight');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete' OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count' OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore' OR v_p->>'campaign_effect' IS DISTINCT FROM 'none' OR v_p->>'run_effect' IS DISTINCT FROM 'continue' OR v_p->>'detail_mode' IS DISTINCT FROM 'write' OR v_p->>'detail_status_id' IS DISTINCT FROM '21' OR v_p->>'requeue_after_minutes' IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'V719 postflight: chính sách FB60 (%) ra %', 'in_flight', v_p; END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_reels_invalid', NULL, 'fb_post_page', 'facebook_page_post', 'desktop', 'after_send');
  IF v_p->>'target_effect' IS DISTINCT FROM 'complete' OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count' OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore' OR v_p->>'campaign_effect' IS DISTINCT FROM 'none' OR v_p->>'run_effect' IS DISTINCT FROM 'continue' OR v_p->>'detail_mode' IS DISTINCT FROM 'write' OR v_p->>'detail_status_id' IS DISTINCT FROM '21' OR v_p->>'requeue_after_minutes' IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'V719 postflight: chính sách FB60 (%) ra %', 'after_send', v_p; END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_reels_daily_limit', NULL, 'fb_post_page', 'facebook_page_post', 'desktop', 'before_send');
  IF v_p->>'target_effect' IS DISTINCT FROM 'requeue_after' OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count' OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore' OR v_p->>'campaign_effect' IS DISTINCT FROM 'none' OR v_p->>'run_effect' IS DISTINCT FROM 'continue' OR v_p->>'detail_mode' IS DISTINCT FROM 'suppress' OR v_p->>'detail_status_id' IS DISTINCT FROM '21' OR v_p->>'requeue_after_minutes' IS DISTINCT FROM '1440' THEN RAISE EXCEPTION 'V719 postflight: chính sách FB61 (%) ra %', 'before_send', v_p; END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_reels_daily_limit', NULL, 'fb_post_page', 'facebook_page_post', 'desktop', 'in_flight');
  IF v_p->>'target_effect' IS DISTINCT FROM 'requeue_after' OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count' OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore' OR v_p->>'campaign_effect' IS DISTINCT FROM 'none' OR v_p->>'run_effect' IS DISTINCT FROM 'continue' OR v_p->>'detail_mode' IS DISTINCT FROM 'suppress' OR v_p->>'detail_status_id' IS DISTINCT FROM '21' OR v_p->>'requeue_after_minutes' IS DISTINCT FROM '1440' THEN RAISE EXCEPTION 'V719 postflight: chính sách FB61 (%) ra %', 'in_flight', v_p; END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_fb_page_reels_daily_limit', NULL, 'fb_post_page', 'facebook_page_post', 'desktop', 'after_send');
  IF v_p->>'target_effect' IS DISTINCT FROM 'requeue_after' OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count' OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore' OR v_p->>'campaign_effect' IS DISTINCT FROM 'none' OR v_p->>'run_effect' IS DISTINCT FROM 'continue' OR v_p->>'detail_mode' IS DISTINCT FROM 'suppress' OR v_p->>'detail_status_id' IS DISTINCT FROM '21' OR v_p->>'requeue_after_minutes' IS DISTINCT FROM '1440' THEN RAISE EXCEPTION 'V719 postflight: chính sách FB61 (%) ra %', 'after_send', v_p; END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_media_video_too_large', NULL, 'fb_post_page', 'facebook_page_post', 'desktop', 'before_send');
  IF v_p->>'target_effect' IS DISTINCT FROM 'requeue' OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count' OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore' OR v_p->>'campaign_effect' IS DISTINCT FROM 'pause' OR v_p->>'run_effect' IS DISTINCT FROM 'end_unit' OR v_p->>'detail_mode' IS DISTINCT FROM 'suppress' OR v_p->>'detail_status_id' IS DISTINCT FROM '21' OR v_p->>'requeue_after_minutes' IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'V719 postflight: chính sách CFG22 (%) ra %', 'before_send', v_p; END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_media_video_too_large', NULL, 'fb_post_page', 'facebook_page_post', 'desktop', 'in_flight');
  IF v_p->>'target_effect' IS DISTINCT FROM 'requeue' OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count' OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore' OR v_p->>'campaign_effect' IS DISTINCT FROM 'pause' OR v_p->>'run_effect' IS DISTINCT FROM 'end_unit' OR v_p->>'detail_mode' IS DISTINCT FROM 'suppress' OR v_p->>'detail_status_id' IS DISTINCT FROM '21' OR v_p->>'requeue_after_minutes' IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'V719 postflight: chính sách CFG22 (%) ra %', 'in_flight', v_p; END IF;
  v_p := public.aka_agent_engine_resolve_policy('err_media_video_too_large', NULL, 'fb_post_page', 'facebook_page_post', 'desktop', 'after_send');
  IF v_p->>'target_effect' IS DISTINCT FROM 'requeue' OR v_p->>'quota_effect' IS DISTINCT FROM 'no_count' OR v_p->>'target_streak_effect' IS DISTINCT FROM 'ignore' OR v_p->>'campaign_effect' IS DISTINCT FROM 'pause' OR v_p->>'run_effect' IS DISTINCT FROM 'end_unit' OR v_p->>'detail_mode' IS DISTINCT FROM 'suppress' OR v_p->>'detail_status_id' IS DISTINCT FROM '21' OR v_p->>'requeue_after_minutes' IS DISTINCT FROM NULL THEN RAISE EXCEPTION 'V719 postflight: chính sách CFG22 (%) ra %', 'after_send', v_p; END IF;
  SELECT cs.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_page', 'before_send', '{"kind":"block","code":"err_fb_page_not_managed","errorCode":"err_fb_page_not_managed","message":"Nick không quản lý Page này"}'::jsonb) cs;
  IF v_text IS DISTINCT FROM 'err_fb_page_not_managed' THEN RAISE EXCEPTION 'V719 postflight: tín hiệu FB58 ra %', v_text; END IF;
  SELECT cs.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_page', 'before_send', '{"kind":"block","code":"err_fb_page_video_failed","errorCode":"err_fb_page_video_failed","message":"Facebook không nhận video"}'::jsonb) cs;
  IF v_text IS DISTINCT FROM 'err_fb_page_video_failed' THEN RAISE EXCEPTION 'V719 postflight: tín hiệu FB59 ra %', v_text; END IF;
  SELECT cs.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_page', 'before_send', '{"kind":"block","code":"err_fb_page_reels_invalid","errorCode":"err_fb_page_reels_invalid","message":"Video chưa đúng quy cách Reels"}'::jsonb) cs;
  IF v_text IS DISTINCT FROM 'err_fb_page_reels_invalid' THEN RAISE EXCEPTION 'V719 postflight: tín hiệu FB60 ra %', v_text; END IF;
  SELECT cs.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_page', 'before_send', '{"kind":"block","code":"err_fb_page_reels_daily_limit","errorCode":"err_fb_page_reels_daily_limit","message":"Page đã đăng đủ 30 Reels trong 24 giờ"}'::jsonb) cs;
  IF v_text IS DISTINCT FROM 'err_fb_page_reels_daily_limit' THEN RAISE EXCEPTION 'V719 postflight: tín hiệu FB61 ra %', v_text; END IF;
  SELECT cs.error_code INTO v_text FROM public.aka_agent_engine_classify_signal('facebook', 'fb_post_page', 'before_send', '{"kind":"block","code":"err_media_video_too_large","errorCode":"err_media_video_too_large","message":"Video đăng fanpage nặng hơn 100 MB"}'::jsonb) cs;
  IF v_text IS DISTINCT FROM 'err_media_video_too_large' THEN RAISE EXCEPTION 'V719 postflight: tín hiệu CFG22 ra %', v_text; END IF;
END $post$;

COMMIT;
