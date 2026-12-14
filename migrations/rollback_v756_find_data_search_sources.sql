-- Gỡ V756: block 2904 / 2905 / 2910 về code trước V756 (không trả `sources`). Chỉ chạy khi các block đang đúng bản V756
-- (đã ai sửa sau V756 thì dừng, không ghi đè). Nguồn data đã ghi trong DB (V755) giữ nguyên. SINH TỪ scripts/build-v756-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2904 AND md5(code) = '010f7c27135e3e9af5939b8528452b5c') THEN
    RAISE EXCEPTION 'Gỡ V756: block 2904 không phải bản V756 (md5 010f7c27135e3e9af5939b8528452b5c), không ghi đè';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2905 AND md5(code) = 'a04f7872438e7bada95a8a84445ebd1d') THEN
    RAISE EXCEPTION 'Gỡ V756: block 2905 không phải bản V756 (md5 a04f7872438e7bada95a8a84445ebd1d), không ghi đè';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2910 AND md5(code) = '8d05ba0154e80e9941dbbc9d3504d021') THEN
    RAISE EXCEPTION 'Gỡ V756: block 2910 không phải bản V756 (md5 8d05ba0154e80e9941dbbc9d3504d021), không ghi đè';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET code = $v756_block$// Centralized AI find-data filter via ai_using.
const __aiFindDataUsingCode = "fb_extract_data_from_search_posts_ai_filter_v2";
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
// AI lọc bài / comment: thử lại rồi gọi mô hình dự phòng. Câu trả lời phải là JSON có "matched" true / false, sai khuôn cũng tính là lỗi.
// Lỗi không thử lại được (hết tiền, sai khoá, thiếu cấu hình) thì chuyển ngay sang mô hình dự phòng.
const __AI_FILTER_FALLBACK_CODE = 'fb_ai_content_filter_fallback'
const __AI_FILTER_UNAVAILABLE = 'AI lọc bài tạm thời không dùng được'
async function __aiFilterCall(usingCode, payload) {
  const readText = result => {
    const value = result && (result.content ?? result.data ?? result.text ?? result.output ?? result.response)
    if (typeof value === 'string') return value
    if (value === undefined || value === null) return ''
    try { return JSON.stringify(value) } catch (e) { return String(value) }
  }
  const usable = result => {
    if (!result || result.ok !== true) return false
    const text = readText(result).trim()
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
    const body = (fenced ? fenced[1] : text).trim()
    const start = body.indexOf('{')
    const end = body.lastIndexOf('}')
    if (start < 0 || end <= start) return false
    try {
      const parsed = JSON.parse(body.slice(start, end + 1))
      return typeof parsed.matched === 'boolean' || typeof parsed.match === 'boolean'
    } catch (e) {
      return false
    }
  }
  const hopeless = message => /lỗi (?:400|401|402|403|404)\b|Không tìm thấy cấu hình AI|Thiếu mã cấu hình AI|no credits|insufficient|credit_balance/i.test(message)
  const abortSignal = typeof signal !== 'undefined' ? signal : undefined
  const plan = [[usingCode, 3], [__AI_FILTER_FALLBACK_CODE, 2]]
  let lastError = 'AI lỗi'
  for (const [code, tries] of plan) {
    for (let attempt = 0; attempt < tries; attempt++) {
      if (attempt > 0) await helpers.sleep(attempt === 1 ? 2000 : 5000, abortSignal)
      const result = await helpers.callAIUsing(code, payload)
      if (result && result.unsupported) return result
      if (usable(result)) return result
      lastError = result && result.ok === true ? 'AI trả lời sai khuôn' : String((result && (result.error || result.message)) || 'AI lỗi')
      if (hopeless(lastError)) break
    }
  }
  throw new Error(__AI_FILTER_UNAVAILABLE + ' (' + String(lastError).slice(0, 200) + ')')
}
const __callCentralAI = async (usingCode, payload) => {
  if (!usingCode) throw new Error('Thiếu mã cấu hình AI');
  if (typeof helpers.callAIUsing !== 'function') throw new Error('Runtime chưa hỗ trợ helper callAIUsing');
  const result = await __aiFilterCall(usingCode, payload || {});
  if (result && result.unsupported) throw new Error('Runtime chưa hỗ trợ helper callAIUsing');
  if (!result || result.ok !== true) throw new Error(String(result && result.error ? result.error : 'AI lỗi'));
  return result;
};
const __splitMeaningTraits = (prompt) => {
  const lines = String(prompt || '')
    .split(/\r?\n/)
    .map(line => line.replace(/^\s*(?:[-*\u2022]|\d+[.)])\s*/, '').trim())
    .filter(Boolean);
  return lines.length > 0 ? lines : [String(prompt || '').trim()].filter(Boolean);
};
const __extractJsonText = (raw) => {
  const trimmed = String(raw || '').trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const text = (fenced ? fenced[1] : trimmed).trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  return start >= 0 && end > start ? text.slice(start, end + 1) : text;
};
const checkMeaningAI = async (options = {}) => {
  const prompt = String(options.prompt || '').trim();
  const contentText = String(options.contentText || '').trim();
  const entityType = String(options.entityType || 'content').trim() || 'content';
  const traits = __splitMeaningTraits(prompt);
  const criteria = traits.map((trait, index) => (index + 1) + '. ' + trait).join('\n');
  const result = await __callCentralAI(__aiFindDataUsingCode, {
    prompt,
    criteria,
    entity_type: entityType,
    entityType,
    content: JSON.stringify(contentText),
    contentText
  });
  const rawResult = __extractAIText(result && (result.content ?? result.data ?? result.text ?? result.output ?? result.response ?? result.rawResponse ?? result));
  let matched = false;
  let reason = '';
  try {
    const parsed = JSON.parse(__extractJsonText(rawResult));
    matched = parsed.matched === true || parsed.match === true || String(parsed.result || parsed.checkResult || '').toLowerCase() === 'matched';
    reason = String(parsed.reason || parsed.explanation || parsed.message || '').trim();
  } catch {
    const normalized = rawResult.toLowerCase();
    matched = normalized.includes('matched') || normalized.includes('true') || normalized.includes('phù hợp') || normalized.includes('phu hop') || normalized.includes('có');
    reason = rawResult.slice(0, 500);
  }
  return {
    ok: true,
    matched,
    checkResult: matched ? 'matched' : 'not_matched',
    prompt,
    finalPrompt: String(result.renderedUserPrompt || result.rendered_user_prompt || ''),
    rawResult,
    reason,
    provider: result.provider || '',
    model: result.model || ''
  };
};

  function ensureResults() {
    if (!vars.findDataResults || typeof vars.findDataResults !== 'object') vars.findDataResults = {};
    const results = vars.findDataResults;
    if (!Array.isArray(results.phones)) results.phones = [];
    if (!Array.isArray(results.linkGroupZalos)) results.linkGroupZalos = [];
    if (!Array.isArray(results.uids)) results.uids = [];
  if (!Array.isArray(results.uidProfiles)) results.uidProfiles = [];
  if (!Array.isArray(results.phoneProfiles)) results.phoneProfiles = [];
    if (!Array.isArray(results.postLinks)) results.postLinks = [];
    if (!results.sourceData || typeof results.sourceData !== 'object') results.sourceData = {};
    if (!results.sourceData.post || typeof results.sourceData.post !== 'object') results.sourceData.post = {};
    if (!Array.isArray(results.sourceData.post.phones)) results.sourceData.post.phones = [];
    if (!Array.isArray(results.sourceData.post.linkGroupZalos)) results.sourceData.post.linkGroupZalos = [];
    if (!Array.isArray(results.sourceData.post.uids)) results.sourceData.post.uids = [];
    if (!Array.isArray(results.sourceData.post.postLinks)) results.sourceData.post.postLinks = [];
    return results;
  }
  function normalizeKeywordText(value) {
    return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
  }
  function keywordList() {
    return String(vars.postKeywords || '').split(',').map(x => normalizeKeywordText(x.trim())).filter(Boolean);
  }
  function matchesContent(text) {
    if (!vars.isFindPostByKeywords) return true;
    const words = keywordList();
    if (words.length === 0) return true;
    const haystack = normalizeKeywordText(text);
    return words.some(word => haystack.includes(word));
  }
  function isMeaningAiEnabled() { return vars.isFindPostByContentAI === true && String(vars.postContentAI || '').trim().length > 0; }
  function createEmptyMeaningAiCheck() {
    return { ok: true, matched: true, checkResult: '', prompt: String(vars.postContentAI || ''), finalPrompt: '', rawResult: '', reason: '', error: '' };
  }
  function normalizeMeaningAiCheck(result) {
    if (result && result.unsupported) {
      return { ok: false, matched: false, checkResult: 'error', prompt: String(vars.postContentAI || ''), finalPrompt: '', rawResult: '', reason: 'Runtime chưa hỗ trợ helper callAIUsing', error: 'Runtime chưa hỗ trợ helper callAIUsing' };
    }
    const raw = result && typeof result === 'object' ? result : {};
    const checkResult = String(raw.checkResult || raw.check_result || (raw.ok === true ? (raw.matched === true ? 'matched' : 'not_matched') : 'error'));
    return { ok: raw.ok === true, matched: raw.matched === true, checkResult, prompt: String(raw.prompt || vars.postContentAI || ''), finalPrompt: String(raw.finalPrompt || raw.final_prompt || ''), rawResult: String(raw.rawResult || raw.raw_result || ''), reason: String(raw.reason || raw.error || ''), error: String(raw.error || '') };
  }
  async function checkMeaningAi(content, entityType) {
    if (!isMeaningAiEnabled()) return createEmptyMeaningAiCheck();
    const result = await checkMeaningAI({ contentText: String(content || ''), prompt: String(vars.postContentAI || ''), entityType });
    return normalizeMeaningAiCheck(result);
  }
  function isMeaningAiAccepted(aiCheck) { return !isMeaningAiEnabled() || (aiCheck && aiCheck.ok === true && aiCheck.matched === true); }
  function isMeaningAiFailed(aiCheck) { return isMeaningAiEnabled() && (!aiCheck || aiCheck.ok !== true); }
  function getMeaningAiMessage(aiCheck) {
    if (isMeaningAiFailed(aiCheck)) return 'Lỗi kiểm tra ý nghĩa AI: ' + String(aiCheck && (aiCheck.error || aiCheck.reason) ? (aiCheck.error || aiCheck.reason) : 'Không rõ nguyên nhân');
    if (isMeaningAiEnabled() && aiCheck && aiCheck.matched !== true) return 'Không đúng ý nghĩa AI';
    return 'Đúng ý nghĩa AI';
  }
  function buildFilterData(matchedKeyword, aiCheck) {
    const keywordEnabled = vars.isFindPostByKeywords === true && String(vars.postKeywords || '').trim().length > 0;
    const rawResult = String(aiCheck && aiCheck.rawResult ? aiCheck.rawResult : '');
    const reason = String(aiCheck && aiCheck.reason ? aiCheck.reason : '');
    return { keywordEnabled, keyword: keywordEnabled ? String(vars.postKeywords || '') : null, matchedKeyword: keywordEnabled ? matchedKeyword : null, aiPrompt: String(vars.postContentAI || '') || null, aiFinalPrompt: String(aiCheck && aiCheck.finalPrompt ? aiCheck.finalPrompt : ''), aiRawResult: rawResult, aiCheckResult: String(aiCheck && aiCheck.checkResult ? aiCheck.checkResult : ''), aiMatched: aiCheck && typeof aiCheck.matched === 'boolean' ? aiCheck.matched : null, aiReason: reason || null, aiResult: rawResult || null };
  }
  function normalizePhone(value) {
    const raw = String(value || '').trim();
    const compact = raw.replace(/[\s.\-]/g, '');
    let digits = compact.replace(/[^\d+]/g, '');
    if (digits.startsWith('+84')) digits = '0' + digits.slice(3);
    else if (digits.startsWith('84')) digits = '0' + digits.slice(2);
    digits = digits.replace(/\D/g, '');
    if (/^0[35789]\d{8}$/.test(digits)) return digits;
    return '';
  }
  function findPhones(text) {
    const matches = String(text || '').match(/(?:\+84|84|0)[\s.\-]?[35789](?:[\s.\-]?\d){8}\b/g) || [];
    return matches.map(normalizePhone).filter(Boolean);
  }
  function findZaloLinks(text) {
    const matches = String(text || '').match(/(?:https?:\/\/)?zalo\.me\/g\/[a-z0-9]+/gi) || [];
    return matches.map(x => x.trim()).filter(Boolean);
  }
  function unique(arr) { return Array.from(new Set((arr || []).map(x => String(x || '').trim()).filter(Boolean))); }
  function authorUidFromItem(item) {
    const rawHref = String(item && item.authorUrl ? item.authorUrl : '').trim();
    const fallbackUid = String(item && item.authorUid ? item.authorUid : '').trim();
    try {
      const url = new URL(rawHref, 'https://www.facebook.com');
      const parts = url.pathname.split('/').map(part => { try { return decodeURIComponent(part); } catch { return part; } }).map(part => part.trim()).filter(Boolean);
      const lowerParts = parts.map(part => part.toLowerCase());
      const firstPathPart = lowerParts[0] || '';
      if (firstPathPart === 'profile.php') {
        const id = url.searchParams.get('id');
        return id ? id.trim() : '';
      }
      const userIndex = lowerParts.indexOf('user');
      if (userIndex >= 0 && parts[userIndex + 1]) return parts[userIndex + 1];
      if (firstPathPart === 'groups') return '';
      const blockedPathParts = new Set(['posts', 'permalink', 'permalink.php', 'story.php', 'photo.php', 'photos', 'watch', 'reel', 'videos', 'video.php']);
      if (lowerParts.some(part => blockedPathParts.has(part))) return '';
      if (parts.length === 1 && parts[0]) return parts[0];
    } catch {}
    return fallbackUid;
  }

  const results = ensureResults();
  const sourcePost = results.sourceData.post;
  const posts = Array.isArray(input.posts) ? input.posts : (Array.isArray(vars.findDataSearchPosts) ? vars.findDataSearchPosts : []);
  
let matchedPosts = 0;
const postFilterEnabled = (
  vars.isFindPostByKeywords === true && String(vars.postKeywords || '').trim().length > 0
) || (
  vars.isFindPostByContentAI === true && String(vars.postContentAI || '').trim().length > 0
);
const matchedPostIndexes = [];
vars.findDataPostFilterEnabled = postFilterEnabled;
vars.findDataMatchedPostIndexes = [];


  if (vars.findDataSearchHasPost) {
    for (let postLoopIndex = 0; postLoopIndex < posts.length; postLoopIndex++) {
    const post = posts[postLoopIndex];
      const content = String(post && post.content ? post.content : '');
      const postIndexForFilter = Math.max(1, Number(post && post.index ? post.index : postLoopIndex + 1));
      const contentMatches = matchesContent(content);
      const shouldExtractPostData = vars.isFindInPost || vars.isFindPostLink;
    const shouldFilterPostForComments = vars.isFindInComment === true && postFilterEnabled;
    const shouldEvaluatePostContent = shouldExtractPostData || shouldFilterPostForComments;
    const meaningAiCheck = shouldEvaluatePostContent && contentMatches ? await checkMeaningAi(content, 'post') : createEmptyMeaningAiCheck();
      const meaningAiAccepted = isMeaningAiAccepted(meaningAiCheck);
      const postAuthorUidForLog = authorUidFromItem(post);
      const postAuthorNameForLog = String(post && post.authorName ? post.authorName : '').trim();
      const postPhonesForLog = findPhones(content);
      const postZaloLinksForLog = findZaloLinks(content);
      const postLinksForLog = post && post.postLink ? [String(post.postLink)] : [];
      const postIndex = post && post.index ? post.index : null;
      const postUrl = String(post && post.postLink ? post.postLink : '');

      if (shouldEvaluatePostContent && !contentMatches) {
        await helpers.logRunEvent({ eventType: 'extract_post_data', eventName: 'Lấy thông tin bài post', targetType: 'post', status: 'skipped', isUserVisible: true, itemIndex: postIndex, targetUrl: postUrl, message: 'Không chứa keyword', extractedData: { entity: { type: 'post', url: postUrl, name: postAuthorNameForLog || null, uid: postAuthorUidForLog || null, contentText: content }, filters: buildFilterData(false, createEmptyMeaningAiCheck()), values: { phones: postPhonesForLog, zaloGroupLinks: postZaloLinksForLog, postLinks: postLinksForLog, uids: unique([postAuthorUidForLog].filter(Boolean)) } }, debugData: { postIndex, authorName: postAuthorNameForLog, authorUrl: String(post && post.authorUrl ? post.authorUrl : ''), rawPostLink: String(post && post.rawPostLink ? post.rawPostLink : ''), searchKeyword: vars.findDataSearchKeyword || '' } });
        continue;
      }

      if (shouldEvaluatePostContent && contentMatches && !meaningAiAccepted) {
        await helpers.logRunEvent({ eventType: 'extract_post_data', eventName: 'Lấy thông tin bài post', targetType: 'post', status: isMeaningAiFailed(meaningAiCheck) ? 'failed' : 'skipped', isUserVisible: true, itemIndex: postIndex, targetUrl: postUrl, message: getMeaningAiMessage(meaningAiCheck), extractedData: { entity: { type: 'post', url: postUrl, name: postAuthorNameForLog || null, uid: postAuthorUidForLog || null, contentText: content }, filters: buildFilterData(true, meaningAiCheck), values: { phones: postPhonesForLog, zaloGroupLinks: postZaloLinksForLog, postLinks: postLinksForLog, uids: unique([postAuthorUidForLog].filter(Boolean)) } }, debugData: { postIndex, authorName: postAuthorNameForLog, authorUrl: String(post && post.authorUrl ? post.authorUrl : ''), rawPostLink: String(post && post.rawPostLink ? post.rawPostLink : ''), searchKeyword: vars.findDataSearchKeyword || '' } });
        continue;
      }

      if (shouldEvaluatePostContent && contentMatches && meaningAiAccepted) {
        matchedPosts++;
      if (postFilterEnabled) matchedPostIndexes.push(postIndexForFilter);
        if (vars.isFindInPost && vars.isFindPhone) { results.phones.push(...postPhonesForLog); sourcePost.phones.push(...postPhonesForLog); for (const phone of postPhonesForLog) results.phoneProfiles.push({ phone, name: postAuthorNameForLog, uid: postAuthorUidForLog, url: String(post && post.authorUrl ? post.authorUrl : ''), source: 'post' }); }
        if (vars.isFindInPost && vars.isFindLinkGroupZalo) { results.linkGroupZalos.push(...postZaloLinksForLog); sourcePost.linkGroupZalos.push(...postZaloLinksForLog); }
        if (vars.isFindInPost && vars.isFindUid && postAuthorUidForLog) { results.uids.push(postAuthorUidForLog); sourcePost.uids.push(postAuthorUidForLog); results.uidProfiles.push({ uid: postAuthorUidForLog, name: postAuthorNameForLog, url: String(post && post.authorUrl ? post.authorUrl : ''), source: 'post' }); }
        if (vars.isFindPostLink) { results.postLinks.push(...postLinksForLog); sourcePost.postLinks.push(...postLinksForLog); }
        await helpers.logRunEvent({ eventType: 'extract_post_data', eventName: 'Lấy thông tin bài post', targetType: 'post', status: 'success', isUserVisible: true, itemIndex: postIndex, targetUrl: postUrl, message: 'Đã duyệt bài post #' + (postIndex || ''), extractedData: { entity: { type: 'post', url: postUrl, name: postAuthorNameForLog || null, uid: postAuthorUidForLog || null, contentText: content }, filters: buildFilterData(contentMatches, meaningAiCheck), values: { phones: postPhonesForLog, zaloGroupLinks: postZaloLinksForLog, postLinks: postLinksForLog, uids: unique([postAuthorUidForLog].filter(Boolean)) } }, debugData: { postIndex, authorName: postAuthorNameForLog, authorUrl: String(post && post.authorUrl ? post.authorUrl : ''), rawPostLink: String(post && post.rawPostLink ? post.rawPostLink : ''), searchKeyword: vars.findDataSearchKeyword || '' } });
      }
    }
  }

  results.phones = unique(results.phones); results.linkGroupZalos = unique(results.linkGroupZalos); results.uids = unique(results.uids); results.postLinks = unique(results.postLinks);
  sourcePost.phones = unique(sourcePost.phones); sourcePost.linkGroupZalos = unique(sourcePost.linkGroupZalos); sourcePost.uids = unique(sourcePost.uids); sourcePost.postLinks = unique(sourcePost.postLinks);
  vars.findDataMatchedPostIndexes = unique(matchedPostIndexes);
  vars.findDataPostFilterEnabled = postFilterEnabled;
  return { matchedPosts, phones: results.phones, linkGroupZalos: results.linkGroupZalos, uids: results.uids, postLinks: results.postLinks };
$v756_block$, updated_at = now()
 WHERE id = 2904 AND md5(code) = '010f7c27135e3e9af5939b8528452b5c';
UPDATE public.auto_blocks SET code = $v756_block$// Centralized AI find-data filter via ai_using.
const __aiFindDataUsingCode = "fb_collect_search_post_comments_ai_filter_v2";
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
// AI lọc bài / comment: thử lại rồi gọi mô hình dự phòng. Câu trả lời phải là JSON có "matched" true / false, sai khuôn cũng tính là lỗi.
// Lỗi không thử lại được (hết tiền, sai khoá, thiếu cấu hình) thì chuyển ngay sang mô hình dự phòng.
const __AI_FILTER_FALLBACK_CODE = 'fb_ai_content_filter_fallback'
const __AI_FILTER_UNAVAILABLE = 'AI lọc bài tạm thời không dùng được'
async function __aiFilterCall(usingCode, payload) {
  const readText = result => {
    const value = result && (result.content ?? result.data ?? result.text ?? result.output ?? result.response)
    if (typeof value === 'string') return value
    if (value === undefined || value === null) return ''
    try { return JSON.stringify(value) } catch (e) { return String(value) }
  }
  const usable = result => {
    if (!result || result.ok !== true) return false
    const text = readText(result).trim()
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
    const body = (fenced ? fenced[1] : text).trim()
    const start = body.indexOf('{')
    const end = body.lastIndexOf('}')
    if (start < 0 || end <= start) return false
    try {
      const parsed = JSON.parse(body.slice(start, end + 1))
      return typeof parsed.matched === 'boolean' || typeof parsed.match === 'boolean'
    } catch (e) {
      return false
    }
  }
  const hopeless = message => /lỗi (?:400|401|402|403|404)\b|Không tìm thấy cấu hình AI|Thiếu mã cấu hình AI|no credits|insufficient|credit_balance/i.test(message)
  const abortSignal = typeof signal !== 'undefined' ? signal : undefined
  const plan = [[usingCode, 3], [__AI_FILTER_FALLBACK_CODE, 2]]
  let lastError = 'AI lỗi'
  for (const [code, tries] of plan) {
    for (let attempt = 0; attempt < tries; attempt++) {
      if (attempt > 0) await helpers.sleep(attempt === 1 ? 2000 : 5000, abortSignal)
      const result = await helpers.callAIUsing(code, payload)
      if (result && result.unsupported) return result
      if (usable(result)) return result
      lastError = result && result.ok === true ? 'AI trả lời sai khuôn' : String((result && (result.error || result.message)) || 'AI lỗi')
      if (hopeless(lastError)) break
    }
  }
  throw new Error(__AI_FILTER_UNAVAILABLE + ' (' + String(lastError).slice(0, 200) + ')')
}
const __callCentralAI = async (usingCode, payload) => {
  if (!usingCode) throw new Error('Thiếu mã cấu hình AI');
  if (typeof helpers.callAIUsing !== 'function') throw new Error('Runtime chưa hỗ trợ helper callAIUsing');
  const result = await __aiFilterCall(usingCode, payload || {});
  if (result && result.unsupported) throw new Error('Runtime chưa hỗ trợ helper callAIUsing');
  if (!result || result.ok !== true) throw new Error(String(result && result.error ? result.error : 'AI lỗi'));
  return result;
};
const __splitMeaningTraits = (prompt) => {
  const lines = String(prompt || '')
    .split(/\r?\n/)
    .map(line => line.replace(/^\s*(?:[-*\u2022]|\d+[.)])\s*/, '').trim())
    .filter(Boolean);
  return lines.length > 0 ? lines : [String(prompt || '').trim()].filter(Boolean);
};
const __extractJsonText = (raw) => {
  const trimmed = String(raw || '').trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const text = (fenced ? fenced[1] : trimmed).trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  return start >= 0 && end > start ? text.slice(start, end + 1) : text;
};
const checkMeaningAI = async (options = {}) => {
  const prompt = String(options.prompt || '').trim();
  const contentText = String(options.contentText || '').trim();
  const entityType = String(options.entityType || 'content').trim() || 'content';
  const traits = __splitMeaningTraits(prompt);
  const criteria = traits.map((trait, index) => (index + 1) + '. ' + trait).join('\n');
  const result = await __callCentralAI(__aiFindDataUsingCode, {
    prompt,
    criteria,
    entity_type: entityType,
    entityType,
    content: JSON.stringify(contentText),
    contentText
  });
  const rawResult = __extractAIText(result && (result.content ?? result.data ?? result.text ?? result.output ?? result.response ?? result.rawResponse ?? result));
  let matched = false;
  let reason = '';
  try {
    const parsed = JSON.parse(__extractJsonText(rawResult));
    matched = parsed.matched === true || parsed.match === true || String(parsed.result || parsed.checkResult || '').toLowerCase() === 'matched';
    reason = String(parsed.reason || parsed.explanation || parsed.message || '').trim();
  } catch {
    const normalized = rawResult.toLowerCase();
    matched = normalized.includes('matched') || normalized.includes('true') || normalized.includes('phù hợp') || normalized.includes('phu hop') || normalized.includes('có');
    reason = rawResult.slice(0, 500);
  }
  return {
    ok: true,
    matched,
    checkResult: matched ? 'matched' : 'not_matched',
    prompt,
    finalPrompt: String(result.renderedUserPrompt || result.rendered_user_prompt || ''),
    rawResult,
    reason,
    provider: result.provider || '',
    model: result.model || ''
  };
};

  if (!vars.findDataSearchHasPost || vars.isFindInComment !== true) {
    vars.findDataSearchComments = [];
    return { commentItems: [] };
  }

  const selectors = {
    posts: await helpers.element('fb_search_post_in_uid'),
    commentButton: await helpers.element('fb_comment_in_post_btn'),
    mostRelevant: await helpers.element('fb_most_relevant_btn'),
    allComments: await helpers.element('fb_all_comments_btn'),
    newestComments: await helpers.element('fb_newest_comments_btn'),
    dialog: await helpers.element('fb_dialog'),
    commentElement: await helpers.element('fb_cmt_element_full'),
    uidInComment: await helpers.element('fb_uid_in_cmt_element'),
    contentInComment: await helpers.element('fb_content_in_cmt_element'),
    closeDialog: await helpers.element('fb_close_dialog_btn')
  };
  const postLimit = Math.max(1, Number(vars.countSearchPostFindData || vars.countPostFindData || 10));
  const commentLimit = Math.max(1, Number(vars.countCommentFindData || 30));
  const sortType = String(vars.sortTypeComment || 'most_relevant');
const postFilterEnabled = vars.findDataPostFilterEnabled === true;
const matchedPostIndexesForComments = Array.isArray(vars.findDataMatchedPostIndexes)
  ? vars.findDataMatchedPostIndexes.map(value => Math.max(1, Number(value) || 0)).filter(Boolean)
  : [];

  const commentResult = await page.evaluate(String.raw`
    const selectors = __args[0];
    const postLimit = __args[1];
    const commentLimit = __args[2];
    const sortType = __args[3];
    const postFilterEnabled = __args[4] === true;
    const matchedPostIndexes = new Set((Array.isArray(__args[5]) ? __args[5] : []).map(value => Math.max(1, Number(value) || 0)).filter(Boolean));
    function delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
    function norm(text) { return String(text || '').replace(/\s+/g, ' ').trim(); }
    function isVisible(el) { if (!el) return false; const style = window.getComputedStyle(el); if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false; const rect = el.getBoundingClientRect(); return rect.width > 0 && rect.height > 0; }
    function xpathAll(xpath, root) { const out = []; if (!xpath) return out; try { const result = document.evaluate(xpath, root || document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null); for (let i = 0; i < result.snapshotLength; i++) out.push(result.snapshotItem(i)); } catch {} return out.filter(Boolean); }
    function first(xpath, root) { return xpathAll(xpath, root)[0] || null; }
    function clickSynthetic(el) { if (!el) return false; try { el.scrollIntoView({ block: 'center', inline: 'center' }); } catch {} const init = { bubbles: true, cancelable: true, view: window }; try { el.dispatchEvent(new PointerEvent('pointerdown', Object.assign({}, init, { pointerId: 1, pointerType: 'mouse' }))); } catch {} try { el.dispatchEvent(new MouseEvent('mousedown', init)); } catch {} try { el.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, init, { pointerId: 1, pointerType: 'mouse' }))); } catch {} try { el.dispatchEvent(new MouseEvent('mouseup', init)); } catch {} try { el.click(); return true; } catch {} return false; }
    async function waitFor(fn, timeoutMs) { const started = Date.now(); while (Date.now() - started < timeoutMs) { const value = fn(); if (value) return value; await delay(300); } return null; }
    function extractUid(href) { if (!href) return ''; try { const url = new URL(href, location.href); const id = url.searchParams.get('id'); if (id) return id; const parts = url.pathname.split('/').filter(Boolean); const userIndex = parts.indexOf('user'); if (userIndex >= 0 && parts[userIndex + 1]) return parts[userIndex + 1]; return parts[parts.length - 1] || ''; } catch { return String(href || '').trim(); } }
    function commentContentOf(comment, authorLink, messageXpath) { const candidates = xpathAll(messageXpath, comment).filter(isVisible).filter(el => !authorLink || el !== authorLink && !(el.contains && el.contains(authorLink))).map(el => (el.innerText || el.textContent || '').trim()).filter(Boolean); return candidates[0] || (comment.innerText || comment.textContent || '').trim(); }
    function findPostElementsFallback() { const main = document.querySelector('[role="main"]') || document.body; const byArticle = Array.from(main.querySelectorAll('[role="article"]')).filter(isVisible).filter(el => { const text = norm(el.innerText || el.textContent || ''); return text.includes('Bình luận') || text.includes('Comment') || text.includes('Chia sẻ') || text.includes('Share'); }); if (byArticle.length > 0) return byArticle; return []; }
    function getPostElements() { const fromElement = xpathAll(selectors.posts).filter(isVisible); return fromElement.length > 0 ? fromElement : findPostElementsFallback(); }

    const rows = [];
    const postCommentStats = [];
    const posts = getPostElements().slice(0, postLimit);
    for (let p = 0; p < posts.length; p++) {
      const post = posts[p];
      const postStat = { postIndex: p + 1, opened: false, sorted: sortType === 'most_relevant', commentsCount: 0, error: '', filteredByPostContent: false };
      if (postFilterEnabled && !matchedPostIndexes.has(p + 1)) {
        postStat.filteredByPostContent = true;
        postStat.error = 'Không đạt điều kiện nội dung bài viết';
        postCommentStats.push(postStat);
        continue;
      }
      try {
        post.scrollIntoView(true);
        await delay(700);
        const button = first(selectors.commentButton, post) || Array.from(post.querySelectorAll('[role="button"]')).filter(isVisible).find(btn => { const text = norm(btn.innerText || btn.textContent || btn.getAttribute('aria-label')); return text === 'Bình luận' || text === 'Comment'; });
        if (!button) { postStat.error = 'Không tìm thấy nút comment'; continue; }
        clickSynthetic(button);
        postStat.opened = true;
        await delay(2000);
        let root = await waitFor(() => first(selectors.dialog, document), 5000);
        if (!root) root = document.documentElement;
        if (sortType !== 'most_relevant') {
          postStat.sorted = false;
          const sortButton = first(selectors.mostRelevant, root) || first(selectors.mostRelevant, document);
          if (sortButton) {
            clickSynthetic(sortButton); await delay(800);
            const optionXpath = sortType === 'newest' ? selectors.newestComments : selectors.allComments;
            const option = first(optionXpath, document);
            if (option) { clickSynthetic(option); postStat.sorted = true; await delay(2000); }
            else { postStat.error = 'Không tìm thấy lựa chọn sắp xếp comment'; }
          } else { postStat.error = 'Không tìm thấy nút sắp xếp comment'; }
        }
        let comments = xpathAll(selectors.commentElement, root);
        const startedAt = Date.now();
        let stableCount = 0;
        while (comments.length < commentLimit && Date.now() - startedAt < 90000 && stableCount < 3) {
          const oldCount = comments.length;
          if (comments.length > 0) comments[comments.length - 1].scrollIntoView(true);
          await delay(1500);
          comments = xpathAll(selectors.commentElement, root);
          stableCount = comments.length <= oldCount ? stableCount + 1 : 0;
        }
        const selectedComments = comments.slice(0, commentLimit);
        postStat.commentsCount = selectedComments.length;
        selectedComments.forEach((comment, i) => {
          const link = first(selectors.uidInComment, comment);
          const href = link ? (link.href || link.getAttribute('href') || '') : '';
          const authorName = link ? (link.innerText || link.textContent || '').trim() : '';
          const content = commentContentOf(comment, link, selectors.contentInComment);
          rows.push({ postIndex: p + 1, commentIndex: i + 1, content, authorName, authorUrl: href, authorUid: extractUid(href) });
        });
      } catch (err) { postStat.error = err && err.message ? err.message : String(err || 'Lỗi mở comment'); }
      finally { const closeButton = first(selectors.closeDialog, document); if (closeButton) { clickSynthetic(closeButton); await delay(1000); } postCommentStats.push(postStat); }
    }
    return { rows, postCommentStats };
  `, selectors, postLimit, commentLimit, sortType, postFilterEnabled, matchedPostIndexesForComments);

  const commentItems = Array.isArray(commentResult) ? commentResult : (commentResult && Array.isArray(commentResult.rows) ? commentResult.rows : []);
  const commentPostStats = commentResult && Array.isArray(commentResult.postCommentStats) ? commentResult.postCommentStats : [];
  vars.findDataSearchComments = commentItems;
  helpers.log('Đã tải ' + vars.findDataSearchComments.length + ' comment từ search');

  function ensureResults() { if (!vars.findDataResults || typeof vars.findDataResults !== 'object') vars.findDataResults = {}; const results = vars.findDataResults; if (!Array.isArray(results.phones)) results.phones = []; if (!Array.isArray(results.linkGroupZalos)) results.linkGroupZalos = []; if (!Array.isArray(results.uids)) results.uids = [];
  if (!Array.isArray(results.uidProfiles)) results.uidProfiles = [];
  if (!Array.isArray(results.phoneProfiles)) results.phoneProfiles = []; if (!results.sourceData || typeof results.sourceData !== 'object') results.sourceData = {}; if (!results.sourceData.comment || typeof results.sourceData.comment !== 'object') results.sourceData.comment = {}; if (!Array.isArray(results.sourceData.comment.phones)) results.sourceData.comment.phones = []; if (!Array.isArray(results.sourceData.comment.linkGroupZalos)) results.sourceData.comment.linkGroupZalos = []; if (!Array.isArray(results.sourceData.comment.uids)) results.sourceData.comment.uids = []; return results; }
  function normalizeKeywordText(value) { return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase(); }
  function keywordList() { return String(vars.commentKeywords || '').split(',').map(x => normalizeKeywordText(x.trim())).filter(Boolean); }
  function matchesContent(text) { if (!vars.isFindCommentByKeywords) return true; const words = keywordList(); if (words.length === 0) return true; const haystack = normalizeKeywordText(text); return words.some(word => haystack.includes(word)); }
  function isMeaningAiEnabled() { return vars.isFindCommentByContentAI === true && String(vars.commentContentAI || '').trim().length > 0; }
  function createEmptyMeaningAiCheck() { return { ok: true, matched: true, checkResult: '', prompt: String(vars.commentContentAI || ''), finalPrompt: '', rawResult: '', reason: '', error: '' }; }
  function normalizeMeaningAiCheck(result) { if (result && result.unsupported) return { ok: false, matched: false, checkResult: 'error', prompt: String(vars.commentContentAI || ''), finalPrompt: '', rawResult: '', reason: 'Runtime chưa hỗ trợ helper callAIUsing', error: 'Runtime chưa hỗ trợ helper callAIUsing' }; const raw = result && typeof result === 'object' ? result : {}; const checkResult = String(raw.checkResult || raw.check_result || (raw.ok === true ? (raw.matched === true ? 'matched' : 'not_matched') : 'error')); return { ok: raw.ok === true, matched: raw.matched === true, checkResult, prompt: String(raw.prompt || vars.commentContentAI || ''), finalPrompt: String(raw.finalPrompt || raw.final_prompt || ''), rawResult: String(raw.rawResult || raw.raw_result || ''), reason: String(raw.reason || raw.error || ''), error: String(raw.error || '') }; }
  async function checkMeaningAi(content, entityType) { if (!isMeaningAiEnabled()) return createEmptyMeaningAiCheck(); const result = await checkMeaningAI({ contentText: String(content || ''), prompt: String(vars.commentContentAI || ''), entityType }); return normalizeMeaningAiCheck(result); }
  function isMeaningAiAccepted(aiCheck) { return !isMeaningAiEnabled() || (aiCheck && aiCheck.ok === true && aiCheck.matched === true); }
  function isMeaningAiFailed(aiCheck) { return isMeaningAiEnabled() && (!aiCheck || aiCheck.ok !== true); }
  function getMeaningAiMessage(aiCheck) { if (isMeaningAiFailed(aiCheck)) return 'Lỗi kiểm tra ý nghĩa AI: ' + String(aiCheck && (aiCheck.error || aiCheck.reason) ? (aiCheck.error || aiCheck.reason) : 'Không rõ nguyên nhân'); if (isMeaningAiEnabled() && aiCheck && aiCheck.matched !== true) return 'Không đúng ý nghĩa AI'; return 'Đúng ý nghĩa AI'; }
  function buildFilterData(matchedKeyword, aiCheck) { const keywordEnabled = vars.isFindCommentByKeywords === true && String(vars.commentKeywords || '').trim().length > 0; const rawResult = String(aiCheck && aiCheck.rawResult ? aiCheck.rawResult : ''); const reason = String(aiCheck && aiCheck.reason ? aiCheck.reason : ''); return { keywordEnabled, keyword: keywordEnabled ? String(vars.commentKeywords || '') : null, matchedKeyword: keywordEnabled ? matchedKeyword : null, aiPrompt: String(vars.commentContentAI || '') || null, aiFinalPrompt: String(aiCheck && aiCheck.finalPrompt ? aiCheck.finalPrompt : ''), aiRawResult: rawResult, aiCheckResult: String(aiCheck && aiCheck.checkResult ? aiCheck.checkResult : ''), aiMatched: aiCheck && typeof aiCheck.matched === 'boolean' ? aiCheck.matched : null, aiReason: reason || null, aiResult: rawResult || null }; }
  function normalizePhone(value) { const raw = String(value || '').trim(); const compact = raw.replace(/[\s.\-]/g, ''); let digits = compact.replace(/[^\d+]/g, ''); if (digits.startsWith('+84')) digits = '0' + digits.slice(3); else if (digits.startsWith('84')) digits = '0' + digits.slice(2); digits = digits.replace(/\D/g, ''); if (/^0[35789]\d{8}$/.test(digits)) return digits; return ''; }
  function findPhones(text) { const matches = String(text || '').match(/(?:\+84|84|0)[\s.\-]?[35789](?:[\s.\-]?\d){8}\b/g) || []; return matches.map(normalizePhone).filter(Boolean); }
  function findZaloLinks(text) { const matches = String(text || '').match(/(?:https?:\/\/)?zalo\.me\/g\/[a-z0-9]+/gi) || []; return matches.map(x => x.trim()).filter(Boolean); }
  function unique(arr) { return Array.from(new Set((arr || []).map(x => String(x || '').trim()).filter(Boolean))); }
  function authorUidFromItem(item) { const rawHref = String(item && item.authorUrl ? item.authorUrl : '').trim(); const fallbackUid = String(item && item.authorUid ? item.authorUid : '').trim(); try { const url = new URL(rawHref, 'https://www.facebook.com'); const parts = url.pathname.split('/').map(part => { try { return decodeURIComponent(part); } catch { return part; } }).map(part => part.trim()).filter(Boolean); const lowerParts = parts.map(part => part.toLowerCase()); const firstPathPart = lowerParts[0] || ''; if (firstPathPart === 'profile.php') { const id = url.searchParams.get('id'); return id ? id.trim() : ''; } const userIndex = lowerParts.indexOf('user'); if (userIndex >= 0 && parts[userIndex + 1]) return parts[userIndex + 1]; if (firstPathPart === 'groups') return ''; const blockedPathParts = new Set(['posts', 'permalink', 'permalink.php', 'story.php', 'photo.php', 'photos', 'watch', 'reel', 'videos', 'video.php']); if (lowerParts.some(part => blockedPathParts.has(part))) return ''; if (parts.length === 1 && parts[0]) return parts[0]; } catch {} return fallbackUid; }

  const results = ensureResults();
  const sourceComment = results.sourceData.comment;
  const commentSourcePosts = Array.isArray(vars.findDataSearchPosts) ? vars.findDataSearchPosts : [];
  const commentsByPost = new Map();
  for (const comment of vars.findDataSearchComments) { const postIndex = Math.max(1, Number(comment && comment.postIndex ? comment.postIndex : 0)); if (!commentsByPost.has(postIndex)) commentsByPost.set(postIndex, []); commentsByPost.get(postIndex).push(comment); }
  const commentLogEvents = [];
  let matchedComments = 0;
  let globalCommentIndex = 0;

  for (const rawStat of commentPostStats) {
    const stat = rawStat && typeof rawStat === 'object' ? rawStat : {};
    const postIndex = Math.max(1, Number(stat.postIndex || 0));
    const commentsCount = Math.max(0, Number(stat.commentsCount || 0));
    const opened = stat.opened === true;
    const sorted = stat.sorted === true;
    const error = String(stat.error || '').trim();
    const sourcePost = commentSourcePosts[postIndex - 1] || {};
    const postUrl = String(sourcePost && sourcePost.postLink ? sourcePost.postLink : '');
    const commentsForPost = commentsByPost.get(postIndex) || [];

    commentLogEvents.push({ eventType: 'open_comments', eventName: 'Mở comment', targetType: 'comment', status: opened ? 'success' : 'skipped', isUserVisible: false, xpath: selectors.commentButton, itemIndex: postIndex, targetUrl: postUrl, message: opened ? 'Đã mở comment của bài post #' + postIndex : 'Bỏ qua mở comment của bài post #' + postIndex, debugData: { postLimit, commentLimit, sortType, postIndex, postUrl, error, searchKeyword: vars.findDataSearchKeyword || '' } });
    if (sortType !== 'most_relevant' && opened) commentLogEvents.push({ eventType: 'sort_comments', eventName: 'Sắp xếp comment', targetType: 'comment', status: sorted ? 'success' : 'failed', isUserVisible: false, itemIndex: postIndex, targetUrl: postUrl, message: sorted ? 'Đã đổi sắp xếp comment của bài post #' + postIndex : (error || 'Không sắp xếp được comment của bài post #' + postIndex), debugData: { sortType, postIndex, postUrl, error, selectors: { sortButton: selectors.mostRelevant, allComments: selectors.allComments, newestComments: selectors.newestComments }, searchKeyword: vars.findDataSearchKeyword || '' } });
    commentLogEvents.push({ eventType: 'collect_comments', eventName: 'Lấy danh sách comment', targetType: 'comment', status: opened ? 'success' : 'skipped', isUserVisible: true, xpath: selectors.commentElement, elementCount: commentsCount, itemIndex: postIndex, targetUrl: postUrl, message: 'Bài post #' + postIndex + ': lấy được ' + commentsCount + ' comment', debugData: { postLimit, commentLimit, sortType, postIndex, postUrl, error, searchKeyword: vars.findDataSearchKeyword || '' } });

    for (const comment of commentsForPost) {
      globalCommentIndex++;
      const content = String(comment && comment.content ? comment.content : '');
      const contentMatches = matchesContent(content);
      const meaningAiCheck = vars.isFindInComment && contentMatches ? await checkMeaningAi(content, 'comment') : createEmptyMeaningAiCheck();
      const meaningAiAccepted = isMeaningAiAccepted(meaningAiCheck);
      const commentAuthorUidForLog = authorUidFromItem(comment);
      const commentAuthorNameForLog = String(comment && comment.authorName ? comment.authorName : '').trim();
      const commentPhonesForLog = findPhones(content);
      const commentZaloLinksForLog = findZaloLinks(content);
      const commentPostLinksForLog = postUrl ? [postUrl] : [];
      const commentIndexInPost = Math.max(1, Number(comment && comment.commentIndex ? comment.commentIndex : 0));
      const authorUrl = String(comment && comment.authorUrl ? comment.authorUrl : '');

      if (vars.isFindInComment && contentMatches && !meaningAiAccepted) {
        commentLogEvents.push({ eventType: 'extract_comment_data', eventName: 'Lấy thông tin comment', targetType: 'comment', status: isMeaningAiFailed(meaningAiCheck) ? 'failed' : 'skipped', isUserVisible: true, itemIndex: commentIndexInPost, targetUrl: authorUrl, message: getMeaningAiMessage(meaningAiCheck), extractedData: { entity: { type: 'comment', url: authorUrl, name: commentAuthorNameForLog || null, uid: commentAuthorUidForLog || null, contentText: content }, filters: buildFilterData(true, meaningAiCheck), values: { phones: commentPhonesForLog, zaloGroupLinks: commentZaloLinksForLog, postLinks: commentPostLinksForLog, uids: unique([commentAuthorUidForLog].filter(Boolean)) } }, debugData: { postIndex, commentIndexInPost, globalCommentIndex, postUrl, authorName: commentAuthorNameForLog, authorUrl, searchKeyword: vars.findDataSearchKeyword || '' } });
        continue;
      }
      if (vars.isFindInComment && contentMatches && meaningAiAccepted) {
        matchedComments++;
        if (vars.isFindPhone) { results.phones.push(...commentPhonesForLog); sourceComment.phones.push(...commentPhonesForLog); for (const phone of commentPhonesForLog) results.phoneProfiles.push({ phone, name: commentAuthorNameForLog, uid: commentAuthorUidForLog, url: authorUrl, source: 'comment' }); }
        if (vars.isFindLinkGroupZalo) { results.linkGroupZalos.push(...commentZaloLinksForLog); sourceComment.linkGroupZalos.push(...commentZaloLinksForLog); }
        if (vars.isFindUid && commentAuthorUidForLog) { results.uids.push(commentAuthorUidForLog); sourceComment.uids.push(commentAuthorUidForLog); results.uidProfiles.push({ uid: commentAuthorUidForLog, name: commentAuthorNameForLog, url: authorUrl, source: 'comment' }); }
        commentLogEvents.push({ eventType: 'extract_comment_data', eventName: 'Lấy thông tin comment', targetType: 'comment', status: 'success', isUserVisible: true, itemIndex: commentIndexInPost, targetUrl: authorUrl, message: 'Đã duyệt comment #' + commentIndexInPost, extractedData: { entity: { type: 'comment', url: authorUrl, name: commentAuthorNameForLog || null, uid: commentAuthorUidForLog || null, contentText: content }, filters: buildFilterData(contentMatches, meaningAiCheck), values: { phones: commentPhonesForLog, zaloGroupLinks: commentZaloLinksForLog, postLinks: commentPostLinksForLog, uids: unique([commentAuthorUidForLog].filter(Boolean)) } }, debugData: { postIndex, commentIndexInPost, globalCommentIndex, postUrl, authorName: commentAuthorNameForLog, authorUrl, searchKeyword: vars.findDataSearchKeyword || '' } });
      } else if (vars.isFindInComment && !contentMatches) {
        commentLogEvents.push({ eventType: 'extract_comment_data', eventName: 'Lấy thông tin comment', targetType: 'comment', status: 'skipped', isUserVisible: true, itemIndex: commentIndexInPost, targetUrl: authorUrl, message: 'Không chứa keyword', extractedData: { entity: { type: 'comment', url: authorUrl, name: commentAuthorNameForLog || null, uid: commentAuthorUidForLog || null, contentText: content }, filters: buildFilterData(false, createEmptyMeaningAiCheck()), values: { phones: commentPhonesForLog, zaloGroupLinks: commentZaloLinksForLog, postLinks: commentPostLinksForLog, uids: unique([commentAuthorUidForLog].filter(Boolean)) } }, debugData: { postIndex, commentIndexInPost, globalCommentIndex, postUrl, authorName: commentAuthorNameForLog, authorUrl, searchKeyword: vars.findDataSearchKeyword || '' } });
      }
    }
  }
  if (commentLogEvents.length > 0) commentLogEvents.push({ eventType: 'collect_comments_summary', eventName: 'Tổng kết comment', targetType: 'comment', status: 'success', isUserVisible: true, elementCount: vars.findDataSearchComments.length, message: 'Tổng cộng lấy được ' + vars.findDataSearchComments.length + ' comment từ search', debugData: { postLimit, commentLimit, sortType, matchedComments, searchKeyword: vars.findDataSearchKeyword || '' } });
  await helpers.logRunEvents(commentLogEvents);
  results.phones = unique(results.phones); results.linkGroupZalos = unique(results.linkGroupZalos); results.uids = unique(results.uids); sourceComment.phones = unique(sourceComment.phones); sourceComment.linkGroupZalos = unique(sourceComment.linkGroupZalos); sourceComment.uids = unique(sourceComment.uids);
  vars.findDataSearchMatchedComments = matchedComments;
  return { commentItems: vars.findDataSearchComments, commentPostStats, matchedComments };
$v756_block$, updated_at = now()
 WHERE id = 2905 AND md5(code) = 'a04f7872438e7bada95a8a84445ebd1d';
UPDATE public.auto_blocks SET code = $v756_block$  function unique(arr) { return Array.from(new Set((arr || []).map(x => String(x || '').trim()).filter(Boolean))); }
  function uniqueGroups(rawGroups) { const map = new Map(); for (const rawGroup of Array.isArray(rawGroups) ? rawGroups : []) { if (!rawGroup || typeof rawGroup !== 'object') continue; const url = String(rawGroup.url || '').trim(); const key = url.replace(/\/+$/g, '').toLowerCase(); if (!url || !key || map.has(key)) continue; map.set(key, { url, name: String(rawGroup.name || '').trim(), privacy: String(rawGroup.privacy || '').trim(), memberCount: Number(rawGroup.memberCount || 0), postsPerDay: Number(rawGroup.postsPerDay || 0), keyword: String(rawGroup.keyword || vars.findDataSearchKeyword || '').trim(), ...(typeof rawGroup.adminScan === 'string' && rawGroup.adminScan ? { adminScan: rawGroup.adminScan, admins: Array.isArray(rawGroup.admins) ? rawGroup.admins : [] } : {}) }); } return Array.from(map.values()); }
  function uniqueUidProfiles(arr, allowedUids) { const allowed = new Set(unique(allowedUids)); const map = new Map(); for (const item of Array.isArray(arr) ? arr : []) { if (!item || typeof item !== 'object') continue; const uid = String(item.uid || '').trim(); if (!uid || !allowed.has(uid)) continue; const current = map.get(uid) || { uid, name: '', url: '', source: '' }; map.set(uid, { uid, name: current.name || String(item.name || '').trim(), url: current.url || String(item.url || '').trim(), source: current.source || String(item.source || '').trim() }); } return Array.from(map.values()); }
  function uniquePhoneProfiles(arr, allowedPhones) { const allowed = new Set(unique(allowedPhones).map(phone => phone.toLowerCase())); const map = new Map(); for (const item of Array.isArray(arr) ? arr : []) { if (!item || typeof item !== 'object') continue; const phone = String(item.phone || '').trim(); const key = phone.toLowerCase(); if (!phone || !allowed.has(key)) continue; const current = map.get(key) || { phone, name: '', uid: '', url: '', source: '' }; map.set(key, { phone: current.phone || phone, name: current.name || String(item.name || '').trim(), uid: current.uid || String(item.uid || '').trim(), url: current.url || String(item.url || '').trim(), source: current.source || String(item.source || '').trim() }); } return Array.from(map.values()); }
  function ensureSourceData(results) { if (!results.sourceData || typeof results.sourceData !== 'object') results.sourceData = {}; for (const key of ['post', 'comment']) { if (!results.sourceData[key] || typeof results.sourceData[key] !== 'object') results.sourceData[key] = {}; if (!Array.isArray(results.sourceData[key].phones)) results.sourceData[key].phones = []; if (!Array.isArray(results.sourceData[key].linkGroupZalos)) results.sourceData[key].linkGroupZalos = []; if (!Array.isArray(results.sourceData[key].uids)) results.sourceData[key].uids = []; } if (!Array.isArray(results.sourceData.post.postLinks)) results.sourceData.post.postLinks = []; if (!results.sourceData.facebookGroups || typeof results.sourceData.facebookGroups !== 'object') results.sourceData.facebookGroups = {}; if (!Array.isArray(results.sourceData.facebookGroups.groups)) results.sourceData.facebookGroups.groups = []; results.sourceData.post.phones = unique(results.sourceData.post.phones); results.sourceData.post.linkGroupZalos = unique(results.sourceData.post.linkGroupZalos); results.sourceData.post.uids = unique(results.sourceData.post.uids); results.sourceData.post.postLinks = unique(results.sourceData.post.postLinks); results.sourceData.comment.phones = unique(results.sourceData.comment.phones); results.sourceData.comment.linkGroupZalos = unique(results.sourceData.comment.linkGroupZalos); results.sourceData.comment.uids = unique(results.sourceData.comment.uids); results.sourceData.facebookGroups.groups = unique(results.sourceData.facebookGroups.groups); return results.sourceData; }
  const results = vars.findDataResults || {};
  const sourceData = ensureSourceData(results);
  const facebookGroups = uniqueGroups(results.facebookGroups || vars.findDataSearchGroups || []);
  sourceData.facebookGroups.groups = unique([...(sourceData.facebookGroups.groups || []), ...facebookGroups.map(group => group.url)]);
  const phones = unique(results.phones); const linkGroupZalos = unique(results.linkGroupZalos); const uids = unique(results.uids); const postLinks = unique(results.postLinks); const uidProfiles = uniqueUidProfiles(results.uidProfiles, uids); const phoneProfiles = uniquePhoneProfiles(results.phoneProfiles, phones);
  const sourceCounts = { post: { phones: sourceData.post.phones.length, linkGroupZalos: sourceData.post.linkGroupZalos.length, uids: sourceData.post.uids.length, postLinks: sourceData.post.postLinks.length }, comment: { phones: sourceData.comment.phones.length, linkGroupZalos: sourceData.comment.linkGroupZalos.length, uids: sourceData.comment.uids.length }, groupMembers: { uids: 0 }, newInteractors: { uids: 0 }, facebookGroups: { groups: sourceData.facebookGroups.groups.length } };
  const total = phones.length + linkGroupZalos.length + uids.length + postLinks.length + facebookGroups.length;
  const notes = [];
  if (vars.isFindPhone) notes.push('Đã tìm được ' + phones.length + ' số điện thoại');
  if (vars.isFindLinkGroupZalo) notes.push('Đã tìm được ' + linkGroupZalos.length + ' link group Zalo');
  if (vars.isFindUid) notes.push('Đã tìm được ' + uids.length + ' UID');
  if (vars.isFindPostLink) notes.push('Đã tìm được ' + postLinks.length + ' link bài post');
  if (vars.isFindFacebookGroup) notes.push('Đã tìm được ' + facebookGroups.length + ' link group Facebook');
  const message = notes.join(' - ') || 'Không có loại data nào được chọn';
  vars.findDataResults = { phones, linkGroupZalos, uids, postLinks, groupMembers: [], facebookGroups, uidProfiles, phoneProfiles, sourceData, sourceCounts };
  helpers.log(message);
  if (vars.findDataSearchHasPost || vars.findDataSearchHasGroup) {
    await helpers.logRunEvent({ eventType: 'find_data_source_summary', eventName: 'Tổng kết tìm data', targetType: 'summary', status: 'success', isUserVisible: true, elementCount: total, message, extractedData: { entity: { type: 'summary', url: '', name: String(vars.findDataSearchKeyword || vars.inputDataUid || vars.inputDataName || ''), uid: null, contentText: message }, filters: { keywordEnabled: false, keyword: null, matchedKeyword: null, aiPrompt: null, aiFinalPrompt: '', aiRawResult: '', aiCheckResult: '', aiMatched: null, aiReason: null, aiResult: null }, values: { phones, zaloGroupLinks: linkGroupZalos, postLinks, uids, facebookGroups: facebookGroups.map(group => group.url), uidProfiles, phoneProfiles } }, debugData: { searchKeyword: vars.findDataSearchKeyword || vars.inputDataUid || vars.inputDataName || '', sourceCounts, facebookGroups } });
  }
  return { ok: true, searchKeyword: vars.findDataSearchKeyword || vars.inputDataUid || vars.inputDataName || '', phones, linkGroupZalos, uids, postLinks, groupMembers: [], facebookGroups, uidProfiles, phoneProfiles, sourceCounts, total, message };
$v756_block$, updated_at = now()
 WHERE id = 2910 AND md5(code) = '8d05ba0154e80e9941dbbc9d3504d021';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2904 AND md5(code) = '023c452504d3e5c40b584fbb146c26bc') THEN
    RAISE EXCEPTION 'Gỡ V756 postflight: block 2904 chưa về code cũ';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2905 AND md5(code) = '79ae67b90927a743a24f146f92245b42') THEN
    RAISE EXCEPTION 'Gỡ V756 postflight: block 2905 chưa về code cũ';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2910 AND md5(code) = '0c15da28a84eaad80cb4169f088c56b6') THEN
    RAISE EXCEPTION 'Gỡ V756 postflight: block 2910 chưa về code cũ';
  END IF;
END $post$;

COMMIT;
