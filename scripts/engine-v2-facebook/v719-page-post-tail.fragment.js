// Đăng fanpage bản 04/12/2026, sửa 07/12/2026 (docs/FANPAGE_PLAN.md bản 3): dùng lại mã Business đang có trên trang, mã lỗi "Nick không quản lý
// Page". Ảnh đăng như cách cũ; mất mạng / Facebook lỗi tạm thời ở các bước trước lúc đăng bài (mở Business, lấy mã Page, tải ảnh tạm) thì thử lại rồi
// về hàng đợi (anh đồng ý 04/12/2026), lỗi ở bước đăng bài vẫn đóng như cũ. Không đăng video / Reels: thử thật 07/12/2026 Facebook chặn video
// (#368 "Cần kiểm tra bảo mật") và Reels (#10 Permission Denied) với mã Page đổi từ mã Business; anh chốt bỏ video, giữ việc 1 và 3.
// Mọi lỗi trước lúc đăng trả actionResult "chưa gửi" (operationState not_committed): bước này ghi dấu "đang gửi" trước khi block chạy.
const ACTION_CODE = 'fb_post_page'
const pageLabel = pageName || pageUid
const retryDelays = Array.isArray(vars.pageUploadRetryMs) ? vars.pageUploadRetryMs.map(Number) : [2000, 10000, 30000]

// Kết quả theo hợp đồng actionResult: chính sách của mã quyết định data / lượt / chuỗi lỗi (migration V719).
function actionFailure(errorCode, message, operationState, extra) {
  const data = { source: 'fb_page_post_api', pageUid, ...(extra || {}) }
  return {
    ok: false,
    posted: false,
    pageUid,
    pageName,
    error: message,
    actionResult: {
      actionCode: ACTION_CODE,
      statusCode: errorCode === 'err_network_offline' ? 'campaign_detail_error' : 'campaign_detail_failed',
      errorCode,
      inputDataId: vars.inputDataId ?? null,
      operationState,
      message,
      data
    }
  }
}

// Lỗi gọi không có mã HTTP là mất mạng, trừ khi tệp ảnh không còn trên máy (PageController báo trước khi gửi gì): ca đó đóng như cũ.
function isNetworkFailure(result) {
  if (!result || result.ok || Number(result.status || 0) !== 0) return false
  return !/^apiCall multipart: file not found/.test(String((result.graphError && result.graphError.message) || ''))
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
  if (isTransientFailure(pageTokenResponse)) return postRetryLater(pageTokenResponse, 'page_token')
  return fail(pageTokenResponse.graphError, { graphResponse: redactTokens(pageTokenResponse.data) })
}

const pageTokenData = asObject(pageTokenResponse.data)
const pageAccessToken = String(pageTokenData.access_token || '').trim()
// Facebook trả thông tin Page mà không kèm access_token khi nick không quản lý Page (90 ngày tới 04/12/2026: 31 dòng data).
if (!pageAccessToken) return notManaged()
helpers.log('Đã lấy page token, chuẩn bị đăng bài')

// ---------------------------------------------------------------- Ảnh (như cũ)
