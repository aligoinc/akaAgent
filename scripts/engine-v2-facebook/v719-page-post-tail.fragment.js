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
  return await page.evaluate(`__TOKEN_SCRIPT__`)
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
