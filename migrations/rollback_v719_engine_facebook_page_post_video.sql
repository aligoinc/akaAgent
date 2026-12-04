-- Gỡ migration_v719_engine_facebook_page_post_video: trả block 2878 và danh mục bước 18 về bản trước V719; tắt 5 mã mới và dòng chính sách nguồn v719
-- (không xoá: auto_engine_outcomes có thể đã giữ mã); bỏ các mã khỏi knownCodes. Chỉ chạy khi block đang đúng bản V719.
-- Sinh bằng scripts/build-v719-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2878 AND md5(code) = '014711850c0623fc8867c9b48ad80a23') THEN
    RAISE EXCEPTION 'Gỡ V719: block 2878 khác bản V719 (md5 014711850c0623fc8867c9b48ad80a23)';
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
    const response = await page.apiCall(opts)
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

helpers.log('Mở Business/Facebook để lấy phiên đăng nhập')
await page.navigate(businessUrl)
await helpers.sleep(4000, signal)

helpers.log('Đang lấy user access token từ session Business')
const userAccessToken = await page.evaluate(`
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

if (!userAccessToken) {
  throw new Error('Facebook đang yêu cầu nhập mã xác minh cho tài khoản này. Bấm chuột phải vào tài khoản, chọn "Kiểm tra nhập mã xác minh Fanpage", nhập mã rồi chạy lại chiến dịch.')
}
helpers.log('Đã lấy user token từ session hiện tại')

const cookieHeader = await page.getCookieHeader('https://graph.facebook.com/')
const graphHeaders = {
  Accept: 'application/json',
  ...(cookieHeader ? { Cookie: cookieHeader } : {})
}

helpers.log('Đang lấy page access token cho fanpage ' + (pageName || pageUid))
const pageTokenResponse = await callGraph('lấy page token', {
  url: graphUrl(pageUid, { fields: 'access_token', access_token: userAccessToken }),
  method: 'GET',
  headers: graphHeaders,
  timeout: 30000
})
if (!pageTokenResponse.ok) return fail(pageTokenResponse.graphError, { graphResponse: redactTokens(pageTokenResponse.data) })

const pageTokenData = asObject(pageTokenResponse.data)
const pageAccessToken = String(pageTokenData.access_token || '').trim()
if (!pageAccessToken) {
  const graphError = {
    phase: 'lấy page token',
    status: Number(pageTokenResponse.status || 200),
    message: 'Graph API không trả page access_token. Kiểm tra quyền pages_manage_posts/pages_read_engagement và quyền quản lý page.'
  }
  logGraphError(graphError)
  return fail(graphError)
}
helpers.log('Đã lấy page token, chuẩn bị đăng bài')

const mediaFbids = []
for (let i = 0; i < images.length; i++) {
  const imagePath = images[i]
  const phase = 'upload ảnh ' + (i + 1) + '/' + images.length
  helpers.log('Đang ' + phase + ' lên fanpage')
  const uploadResponse = await callGraph(phase, {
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
 WHERE id = 2878 AND md5(code) = '014711850c0623fc8867c9b48ad80a23';
UPDATE public.auto_engine_block_steps SET reviewed_code_md5 = 'e8e2097457b5ca0fe6c6a21ab25c8c87', updated_at = now()
 WHERE id = 18 AND block_id = 2878 AND reviewed_code_md5 = '014711850c0623fc8867c9b48ad80a23';
UPDATE public.auto_outcome_policies SET is_active = false WHERE source = 'v719' AND is_active;
UPDATE public.auto_error SET is_active = false, updated_at = now() WHERE error_code IN ('err_fb_page_not_managed', 'err_fb_page_video_failed', 'err_fb_page_reels_invalid', 'err_fb_page_reels_daily_limit', 'err_media_video_too_large');
UPDATE public.auto_system_settings
   SET value = jsonb_set(value::jsonb, '{knownCodes}', (value::jsonb -> 'knownCodes') - ARRAY['err_fb_page_not_managed', 'err_fb_page_video_failed', 'err_fb_page_reels_invalid', 'err_fb_page_reels_daily_limit', 'err_media_video_too_large'])::text, updated_at = now()
 WHERE key = 'engine.error_watch' AND jsonb_typeof(value::jsonb -> 'knownCodes') = 'array';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2878 AND md5(code) = 'e8e2097457b5ca0fe6c6a21ab25c8c87')
     OR EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = 2878 AND reviewed_code_md5 IS DISTINCT FROM 'e8e2097457b5ca0fe6c6a21ab25c8c87')
     OR EXISTS (SELECT 1 FROM public.auto_outcome_policies WHERE source = 'v719' AND is_active)
     OR EXISTS (SELECT 1 FROM public.auto_error WHERE error_code IN ('err_fb_page_not_managed', 'err_fb_page_video_failed', 'err_fb_page_reels_invalid', 'err_fb_page_reels_daily_limit', 'err_media_video_too_large') AND is_active) THEN
    RAISE EXCEPTION 'Gỡ V719: dữ liệu chưa về bản trước V719';
  END IF;
  IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
    DELETE FROM supabase_migrations.schema_migrations WHERE name = 'migration_v719_engine_facebook_page_post_video';
  END IF;
END $post$;

COMMIT;
