-- V757: "Tìm kiếm data trong group" ghi tên group vào nguồn data khi group nhập bằng link (dòng data không có tên): block mở group / tìm từ khóa
-- đọc tên group từ tiêu đề tab ngay sau khi mở trang group, block lọc bài / tải comment / tổng kết dùng tên đó. Dòng data có tên thì giữ tên đó.
-- Chỉ đổi code 5 block engine của workflow 318 (2860, 2863, 2864, 2866, block tìm từ khóa), không đổi workflow, không đổi bộ cũ.
-- SINH TỪ scripts/build-v757-sql.cjs (code cũ: scripts/find-data-group-keyword-search/v752/, mới: blocks/), không sửa tay.
-- Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST). Desktop nạp block khi mở lượt. Gỡ: rollback_v757_find_data_group_name_from_page.sql.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
BEGIN
  IF (SELECT count(*) FROM public.auto_blocks WHERE id = 2860 AND name = '[engine] fb_open_group_discussion' AND md5(code) = '9f3853f97a32fc29226cabd71af96539') <> 1 THEN
    RAISE EXCEPTION 'V757: block "[engine] fb_open_group_discussion" khác bản đã đọc (md5 9f3853f97a32fc29226cabd71af96539), đọc lại và sinh lại';
  END IF;
  IF (SELECT count(*) FROM public.auto_blocks WHERE id = 2863 AND name = '[engine] fb_extract_data_from_group_posts' AND md5(code) = '38ef61d88cc9ee9d26eb178dd4420848') <> 1 THEN
    RAISE EXCEPTION 'V757: block "[engine] fb_extract_data_from_group_posts" khác bản đã đọc (md5 38ef61d88cc9ee9d26eb178dd4420848), đọc lại và sinh lại';
  END IF;
  IF (SELECT count(*) FROM public.auto_blocks WHERE id = 2864 AND name = '[engine] fb_collect_group_comments' AND md5(code) = '7cf9bad96d20dced730275dcdb55bd60') <> 1 THEN
    RAISE EXCEPTION 'V757: block "[engine] fb_collect_group_comments" khác bản đã đọc (md5 7cf9bad96d20dced730275dcdb55bd60), đọc lại và sinh lại';
  END IF;
  IF (SELECT count(*) FROM public.auto_blocks WHERE id = 2866 AND name = '[engine] fb_find_group_data_summary' AND md5(code) = 'e922fd11435a913ca57a93ae17211a4b') <> 1 THEN
    RAISE EXCEPTION 'V757: block "[engine] fb_find_group_data_summary" khác bản đã đọc (md5 e922fd11435a913ca57a93ae17211a4b), đọc lại và sinh lại';
  END IF;
  IF (SELECT count(*) FROM public.auto_blocks WHERE name = '[engine] fb_open_group_keyword_search' AND kind = 'js' AND md5(code) = 'ec91406f58b1d6d2a03fde00d8b20ac0') <> 1 THEN
    RAISE EXCEPTION 'V757: block "[engine] fb_open_group_keyword_search" khác bản đã đọc (md5 ec91406f58b1d6d2a03fde00d8b20ac0), đọc lại và sinh lại';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps s JOIN public.auto_blocks b ON b.id = s.block_id
              WHERE (b.id = 2860 AND b.name = '[engine] fb_open_group_discussion') OR (b.id = 2863 AND b.name = '[engine] fb_extract_data_from_group_posts') OR (b.id = 2864 AND b.name = '[engine] fb_collect_group_comments') OR (b.id = 2866 AND b.name = '[engine] fb_find_group_data_summary') OR (b.name = '[engine] fb_open_group_keyword_search' AND b.kind = 'js')) THEN
    RAISE EXCEPTION 'V757: block tìm data group đã có dòng danh mục bước, xem lại trước khi chạy';
  END IF;
END $pre$;

UPDATE public.auto_blocks SET code = $v757_block$
const raw = String(vars.targetUrl || vars.inputDataUid || input.raw || '').trim();
if (!raw) throw new Error('Thiếu link hoặc UID group');

function normalizeGroupUrl(value) {
  const trimmed = String(value || '').trim();
  if (!trimmed) return '';

  if (/^https?:\/\//i.test(trimmed) || /^(www\.)?facebook\.com\//i.test(trimmed)) {
    const urlText = /^https?:\/\//i.test(trimmed) ? trimmed : 'https://' + trimmed.replace(/^https?:\/\//i, '');
    try {
      const url = new URL(urlText);
      const parts = url.pathname.split('/').filter(Boolean);
      const groupIndex = parts.findIndex(part => part.toLowerCase() === 'groups');
      if (groupIndex >= 0 && parts[groupIndex + 1]) {
        return 'https://www.facebook.com/groups/' + parts[groupIndex + 1];
      }
      url.hash = '';
      url.search = '';
      return url.href.replace(/\/+$/g, '');
    } catch {}
  }

  const cleaned = trimmed.replace(/^\/+|\/+$/g, '');
  const parts = cleaned.split('/').filter(Boolean);
  if (parts[0] && parts[0].toLowerCase() === 'groups' && parts[1]) {
    return 'https://www.facebook.com/groups/' + parts[1];
  }
  return 'https://www.facebook.com/groups/' + cleaned;
}

const groupUrl = normalizeGroupUrl(raw);
vars.findDataGroupUrl = groupUrl;

// Tên group: dòng data nhập bằng link không có tên, đọc tên trên trang để nguồn data hiện tên thay cho link. Tiêu đề tab của trang group
// và trang tìm kiếm trong group là "(N) <tên group> | Facebook" (thẻ h1 trên trang tìm kiếm là "Đoạn chat" nên không dùng). Không ở trang group thì bỏ.
async function readGroupNameFromPage() {
  try {
    const name = await page.evaluate(`
      if (!/^\\/groups\\//.test(location.pathname)) return '';
      const title = String(document.title || '').replace(/\\s+/g, ' ').trim()
        .replace(/^\\(\\d+\\+?\\)\\s*/, '').replace(/\\s*\\|\\s*Facebook\\s*$/i, '');
      return title && !/^facebook$/i.test(title) ? title.slice(0, 300) : '';
    `);
    return String(name || '').trim();
  } catch {
    return '';
  }
}

function parseGroupSearchKeywords(listInput, rawText) {
  const seen = new Set();
  const out = [];
  const push = value => {
    const clean = String(value || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  };
  if (Array.isArray(listInput)) {
    for (const item of listInput) push(item);
  }
  if (out.length === 0 && typeof rawText === 'string') {
    for (const part of rawText.split(/[\r\n,;]+/)) push(part);
  }
  // Tối đa 20 từ khóa mỗi chiến dịch (form chặn khi lưu; chiến dịch cũ lưu nhiều hơn thì lấy 20 từ khóa đầu).
  return out.slice(0, 20);
}

// Khởi tạo sẵn object tham chiếu chia sẻ trước vòng lặp (engine v2 copy shallow vars cho mỗi iteration).
vars.findDataResults = {
  groupName: String(vars.inputDataName || '').trim().slice(0, 300),
  phones: [],
  linkGroupZalos: [],
  uids: [],
  uidProfiles: [],
  phoneProfiles: [],
  postLinks: [],
  groupMembers: [],
  valueKeywords: { phone: {}, uid: {}, zalo: {}, postLink: {} },
  groupSearchKeywords: [],
  sourceData: {
    post: { phones: [], linkGroupZalos: [], uids: [], postLinks: [] },
    comment: { phones: [], linkGroupZalos: [], uids: [] },
    groupMembers: { uids: [] },
    newInteractors: { uids: [] }
  }
};
vars.findDataGroupSearchState = { seenPostKeys: {} };
vars.findDataCurrentSearchKeyword = '';

const needsFeed = vars.isFindInPost === true || vars.isFindInComment === true || vars.isFindPostLink === true || vars.isFindNewInteractors === true;
if (!needsFeed) {
  vars.findDataGroupPasses = [];
  return { groupUrl, skippedFeed: true };
}

const groupSearchKeywords = (
  vars.isFindInGroupByKeywords === true && vars.isFindNewInteractors !== true
) ? parseGroupSearchKeywords(vars.groupSearchKeywordList, vars.groupSearchKeywords) : [];

if (groupSearchKeywords.length > 0) {
  vars.findDataResults.groupSearchKeywords = groupSearchKeywords.slice();
  vars.findDataGroupPasses = groupSearchKeywords.map((keyword, index) => ({
    mode: 'group_search',
    keyword,
    index,
    total: groupSearchKeywords.length
  }));
  const groupLabel = String(vars.inputDataName || '').trim() || groupUrl;
  helpers.log('Bắt đầu group ' + groupLabel + ' (' + groupSearchKeywords.length + ' từ khóa tìm trong group)');
  await helpers.logRunEvent({
    eventType: 'open_group',
    eventName: 'Mở group',
    targetType: 'group',
    status: 'success',
    isUserVisible: false,
    targetUrl: groupUrl,
    message: 'Chuẩn bị tìm ' + groupSearchKeywords.length + ' từ khóa trong group ' + groupLabel,
    debugData: { mode: 'group_search', groupSearchKeywords }
  });
  return { groupUrl, mode: 'group_search', groupSearchKeywords };
}

vars.findDataGroupPasses = [{ mode: 'feed', keyword: '', index: 0, total: 1 }];
helpers.log('Mở group ' + (String(vars.inputDataName || '').trim() || groupUrl));

await page.navigate(groupUrl);
await helpers.sleep(5000, signal);
if (!vars.findDataResults.groupName) vars.findDataResults.groupName = await readGroupNameFromPage();
await helpers.logRunEvent({
  eventType: 'open_group',
  eventName: 'Mở group',
  targetType: 'group',
  status: 'success',
  isUserVisible: false,
  targetUrl: groupUrl,
  message: 'Đã mở group ' + (String(vars.inputDataName || '').trim() || groupUrl)
});

try {
  const discussionTab = await helpers.element('fb_group_discussion_tab');
  if (await page.$(discussionTab)) {
    await page.click(discussionTab);
    await helpers.logRunEvent({
      eventType: 'open_discussion_tab',
      eventName: 'Mở tab thảo luận',
      targetType: 'group',
      status: 'success',
      isUserVisible: false,
      xpath: discussionTab,
      targetUrl: groupUrl
    });
    await helpers.sleep(2000, signal);
  }
} catch {}

return { groupUrl };
$v757_block$, updated_at = now()
 WHERE id = 2860 AND name = '[engine] fb_open_group_discussion' AND md5(code) = '9f3853f97a32fc29226cabd71af96539';
UPDATE public.auto_blocks SET code = $v757_block$// Centralized AI find-data filter via ai_using.
const __aiFindDataUsingCode = "fb_extract_data_from_group_posts_ai_filter_v2";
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
    model: result.model || '',
    logId: result.logId ?? result.log_id ?? null
  };
};


function ensureResults() {
  if (!vars.findDataResults || typeof vars.findDataResults !== 'object') {
    vars.findDataResults = {};
  }
  const results = vars.findDataResults;
  if (!Array.isArray(results.phones)) results.phones = [];
  if (!Array.isArray(results.linkGroupZalos)) results.linkGroupZalos = [];
  if (!Array.isArray(results.uids)) results.uids = [];
  if (!Array.isArray(results.uidProfiles)) results.uidProfiles = [];
  if (!Array.isArray(results.phoneProfiles)) results.phoneProfiles = [];
  if (!Array.isArray(results.postLinks)) results.postLinks = [];
  if (!Array.isArray(results.groupMembers)) results.groupMembers = [];
  if (!Array.isArray(results.sources)) results.sources = [];
  if (!results.sourceData || typeof results.sourceData !== 'object') results.sourceData = {};
  if (!results.sourceData.post || typeof results.sourceData.post !== 'object') results.sourceData.post = {};
  if (!Array.isArray(results.sourceData.post.phones)) results.sourceData.post.phones = [];
  if (!Array.isArray(results.sourceData.post.linkGroupZalos)) results.sourceData.post.linkGroupZalos = [];
  if (!Array.isArray(results.sourceData.post.uids)) results.sourceData.post.uids = [];
  if (!Array.isArray(results.sourceData.post.postLinks)) results.sourceData.post.postLinks = [];
  if (!results.sourceData.newInteractors || typeof results.sourceData.newInteractors !== 'object') results.sourceData.newInteractors = {};
  if (!Array.isArray(results.sourceData.newInteractors.uids)) results.sourceData.newInteractors.uids = [];
  if (!results.valueKeywords || typeof results.valueKeywords !== 'object') results.valueKeywords = {};
  if (!results.valueKeywords.phone || typeof results.valueKeywords.phone !== 'object') results.valueKeywords.phone = {};
  if (!results.valueKeywords.uid || typeof results.valueKeywords.uid !== 'object') results.valueKeywords.uid = {};
  if (!results.valueKeywords.zalo || typeof results.valueKeywords.zalo !== 'object') results.valueKeywords.zalo = {};
  if (!results.valueKeywords.postLink || typeof results.valueKeywords.postLink !== 'object') results.valueKeywords.postLink = {};
  return results;
}

// Nguồn của data (V755): mỗi bài / comment đã ra data một mục, bộ lập lịch ghi vào DB sau lượt chạy.
function __fdsPostKey(post) {
  const fromDedup = String((post && post.dedupKey) || '').trim();
  if (fromDedup) return fromDedup.slice(0, 300);
  const link = String((post && (post.postLink || post.rawPostLink)) || '').trim().replace(/\/+$/g, '').toLowerCase();
  if (link && !link.includes('/search/?') && !link.includes('/search?')) return ('link:' + link).slice(0, 300);
  return '';
}
function __fdsCleanValues(values) {
  const out = {};
  for (const kind of ['phone', 'uid', 'zalo_group', 'post_link']) {
    const list = Array.isArray(values && values[kind]) ? values[kind] : [];
    const clean = Array.from(new Set(list.map(v => String(v || '').trim()).filter(Boolean))).slice(0, 100);
    if (clean.length > 0) out[kind] = clean;
  }
  return out;
}
function __fdsPush(results, entry) {
  if (!results || !entry) return;
  if (!Array.isArray(results.sources)) results.sources = [];
  const values = __fdsCleanValues(entry.values);
  if (Object.keys(values).length === 0 || results.sources.length >= 300) return;
  const keywordEnabled = vars.isFindPostByKeywords === true && String(vars.postKeywords || '').trim().length > 0;
  const ai = entry.ai && typeof entry.ai === 'object' ? entry.ai : null;
  results.sources.push({
    kind: entry.kind,
    postKey: String(entry.postKey || '').slice(0, 300) || undefined,
    commentKey: entry.commentKey ? String(entry.commentKey).slice(0, 280) : undefined,
    containerKind: 'group',
    containerName: String(vars.inputDataName || (vars.findDataResults && vars.findDataResults.groupName) || '').trim().slice(0, 500) || undefined,
    containerUrl: String(vars.findDataGroupUrl || '').trim() || undefined,
    postUrl: String(entry.postUrl || '').trim() || undefined,
    commentUrl: String(entry.commentUrl || '').trim() || undefined,
    authorName: String(entry.authorName || '').trim() || undefined,
    authorUid: String(entry.authorUid || '').trim() || undefined,
    authorUrl: String(entry.authorUrl || '').trim() || undefined,
    postContent: String(entry.postContent || '').slice(0, 20000) || undefined,
    commentContent: entry.commentContent ? String(entry.commentContent).slice(0, 20000) : undefined,
    searchKeyword: String(entry.searchKeyword || '').trim() || undefined,
    keywordFilter: entry.keywordFilter !== undefined ? (entry.keywordFilter || undefined) : (keywordEnabled ? String(vars.postKeywords || '').trim() : undefined),
    aiPrompt: ai && ai.enabled ? (String(ai.prompt !== undefined ? ai.prompt : vars.postContentAI || '').trim() || undefined) : undefined,
    aiMatched: ai && ai.enabled ? (ai.matched === true) : undefined,
    aiReason: ai && ai.enabled ? (String(ai.reason || '').trim().slice(0, 4000) || undefined) : undefined,
    aiLogId: ai && ai.enabled && ai.logId ? ai.logId : undefined,
    values
  });
}

function recordValueKeyword(results, bucketName, rawValue, keyword) {
  const kw = String(keyword || '').trim();
  const val = String(rawValue || '').trim();
  if (!kw || !val || !results || !results.valueKeywords) return;
  const bucket = results.valueKeywords[bucketName];
  if (!bucket || typeof bucket !== 'object') return;
  const key = bucketName === 'phone'
    ? val.replace(/[\s.\-()+]/g, '').toLowerCase()
    : bucketName === 'postLink'
      ? val.replace(/\/+$/g, '').toLowerCase()
      : val.toLowerCase();
  if (!key) return;
  if (!Array.isArray(bucket[key])) bucket[key] = [];
  if (!bucket[key].includes(kw)) bucket[key].push(kw);
}

function normalizeKeywordText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}
function keywordList() {
  return String(vars.postKeywords || '')
    .split(',')
    .map(x => normalizeKeywordText(x.trim()))
    .filter(Boolean);
}

function matchesContent(text) {
  if (!vars.isFindPostByKeywords) return true;
  const words = keywordList();
  if (words.length === 0) return true;
  const haystack = normalizeKeywordText(text);
  return words.some(word => haystack.includes(word));
}

function isMeaningAiEnabled() {
  return vars.isFindPostByContentAI === true && String(vars.postContentAI || '').trim().length > 0;
}

function createEmptyMeaningAiCheck() {
  return {
    ok: true,
    matched: true,
    checkResult: '',
    prompt: String(vars.postContentAI || ''),
    finalPrompt: '',
    rawResult: '',
    reason: '',
    error: ''
  };
}

function normalizeMeaningAiCheck(result) {
  if (result && result.unsupported) {
    return {
      ok: false,
      matched: false,
      checkResult: 'error',
      prompt: String(vars.postContentAI || ''),
      finalPrompt: '',
      rawResult: '',
      reason: 'Runtime chưa hỗ trợ helper callAIUsing',
      error: 'Runtime chưa hỗ trợ helper callAIUsing'
    };
  }
  const raw = result && typeof result === 'object' ? result : {};
  const checkResult = String(raw.checkResult || raw.check_result || (raw.ok === true ? (raw.matched === true ? 'matched' : 'not_matched') : 'error'));
  return {
    ok: raw.ok === true,
    matched: raw.matched === true,
    checkResult,
    prompt: String(raw.prompt || vars.postContentAI || ''),
    finalPrompt: String(raw.finalPrompt || raw.final_prompt || ''),
    rawResult: String(raw.rawResult || raw.raw_result || ''),
    reason: String(raw.reason || raw.error || ''),
    error: String(raw.error || ''),
    logId: raw.logId ?? null
  };
}

async function checkMeaningAi(content, entityType) {
  if (!isMeaningAiEnabled()) return createEmptyMeaningAiCheck();
  const result = await checkMeaningAI({
    contentText: String(content || ''),
    prompt: String(vars.postContentAI || ''),
    entityType
  });
  return normalizeMeaningAiCheck(result);
}

function isMeaningAiAccepted(aiCheck) {
  return !isMeaningAiEnabled() || (aiCheck && aiCheck.ok === true && aiCheck.matched === true);
}

function isMeaningAiFailed(aiCheck) {
  return isMeaningAiEnabled() && (!aiCheck || aiCheck.ok !== true);
}

function getMeaningAiMessage(aiCheck) {
  if (isMeaningAiFailed(aiCheck)) return 'Lỗi kiểm tra ý nghĩa AI: ' + String(aiCheck && (aiCheck.error || aiCheck.reason) ? (aiCheck.error || aiCheck.reason) : 'Không rõ nguyên nhân');
  if (isMeaningAiEnabled() && aiCheck && aiCheck.matched !== true) return 'Không đúng ý nghĩa AI';
  return 'Đúng ý nghĩa AI';
}

function buildFilterData(matchedKeyword, aiCheck) {
  const keywordEnabled = vars.isFindPostByKeywords === true && String(vars.postKeywords || '').trim().length > 0;
  const rawResult = String(aiCheck && aiCheck.rawResult ? aiCheck.rawResult : '');
  const reason = String(aiCheck && aiCheck.reason ? aiCheck.reason : '');
  return {
    keywordEnabled,
    keyword: keywordEnabled ? String(vars.postKeywords || '') : null,
    matchedKeyword: keywordEnabled ? matchedKeyword : null,
    aiPrompt: String(vars.postContentAI || '') || null,
    aiFinalPrompt: String(aiCheck && aiCheck.finalPrompt ? aiCheck.finalPrompt : ''),
    aiRawResult: rawResult,
    aiCheckResult: String(aiCheck && aiCheck.checkResult ? aiCheck.checkResult : ''),
    aiMatched: aiCheck && typeof aiCheck.matched === 'boolean' ? aiCheck.matched : null,
    aiReason: reason || null,
    aiResult: rawResult || null
  };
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

function unique(arr) {
  return Array.from(new Set((arr || []).map(x => String(x || '').trim()).filter(Boolean)));
}

function authorUidFromItem(item) {
  const rawHref = String(item && item.authorUrl ? item.authorUrl : '').trim();
  const fallbackUid = String(item && item.authorUid ? item.authorUid : '').trim();

  try {
    const url = new URL(rawHref, 'https://www.facebook.com');
    const parts = url.pathname
      .split('/')
      .map(part => {
        try { return decodeURIComponent(part); } catch { return part; }
      })
      .map(part => part.trim())
      .filter(Boolean);
    const lowerParts = parts.map(part => part.toLowerCase());
    const firstPathPart = lowerParts[0] || '';

    if (firstPathPart === 'profile.php') {
      const id = url.searchParams.get('id');
      return id ? id.trim() : '';
    }

    const userIndex = lowerParts.indexOf('user');
    if (userIndex >= 0 && parts[userIndex + 1]) return parts[userIndex + 1];

    const mpIndex = lowerParts.indexOf('marketplace');
    if (mpIndex >= 0 && lowerParts[mpIndex + 1] === 'profile' && parts[mpIndex + 2]) return parts[mpIndex + 2];

    if (firstPathPart === 'groups') return '';

    const blockedPathParts = new Set(['posts', 'permalink', 'permalink.php', 'story.php', 'photo.php', 'photos', 'watch', 'reel', 'videos', 'video.php']);
    if (lowerParts.some(part => blockedPathParts.has(part))) return '';

    if (parts.length === 1 && parts[0]) return parts[0];
  } catch {}

  return fallbackUid;
}

const results = ensureResults();
const sourcePost = results.sourceData.post;
const sourceNewInteractors = results.sourceData.newInteractors;
const posts = Array.isArray(input.posts) ? input.posts : (Array.isArray(vars.findDataPosts) ? vars.findDataPosts : []);

let matchedPosts = 0;
const postFilterEnabled = (
  vars.isFindPostByKeywords === true && String(vars.postKeywords || '').trim().length > 0
) || (
  vars.isFindPostByContentAI === true && String(vars.postContentAI || '').trim().length > 0
);
const matchedPostIndexes = [];
vars.findDataPostFilterEnabled = postFilterEnabled;
vars.findDataMatchedPostIndexes = [];


if (vars.isFindInPost || vars.isFindInComment || vars.isFindPostLink || vars.isFindNewInteractors) {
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

    if (shouldEvaluatePostContent && !contentMatches) {
      await helpers.logRunEvent({
        eventType: 'extract_post_data',
        eventName: 'Lấy thông tin bài post',
        targetType: 'post',
        status: 'skipped',
        isUserVisible: true,
        itemIndex: post && post.index ? post.index : null,
        targetUrl: String(post && post.postLink ? post.postLink : ''),
        message: 'Không chứa keyword',
        extractedData: {
          entity: {
            type: 'post',
            url: String(post && post.postLink ? post.postLink : ''),
            name: postAuthorNameForLog || null,
            uid: postAuthorUidForLog || null,
            contentText: content
          },
          filters: buildFilterData(false, createEmptyMeaningAiCheck()),
          values: {
            phones: postPhonesForLog,
            zaloGroupLinks: postZaloLinksForLog,
            postLinks: postLinksForLog,
            uids: unique([postAuthorUidForLog].filter(Boolean))
          }
        },
        debugData: {
          postIndex: post && post.index ? post.index : null,
          authorName: postAuthorNameForLog,
          authorUrl: String(post && post.authorUrl ? post.authorUrl : ''),
          rawPostLink: String(post && post.rawPostLink ? post.rawPostLink : '')
        }
      });
    }

    if (shouldEvaluatePostContent && contentMatches && !meaningAiAccepted) {
      await helpers.logRunEvent({
        eventType: 'extract_post_data',
        eventName: 'Lấy thông tin bài post',
        targetType: 'post',
        status: isMeaningAiFailed(meaningAiCheck) ? 'failed' : 'skipped',
        isUserVisible: true,
        itemIndex: post && post.index ? post.index : null,
        targetUrl: String(post && post.postLink ? post.postLink : ''),
        message: getMeaningAiMessage(meaningAiCheck),
        extractedData: {
          entity: {
            type: 'post',
            url: String(post && post.postLink ? post.postLink : ''),
            name: postAuthorNameForLog || null,
            uid: postAuthorUidForLog || null,
            contentText: content
          },
          filters: buildFilterData(true, meaningAiCheck),
          values: {
            phones: postPhonesForLog,
            zaloGroupLinks: postZaloLinksForLog,
            postLinks: postLinksForLog,
            uids: unique([postAuthorUidForLog].filter(Boolean))
          }
        },
        debugData: {
          postIndex: post && post.index ? post.index : null,
          authorName: postAuthorNameForLog,
          authorUrl: String(post && post.authorUrl ? post.authorUrl : ''),
          rawPostLink: String(post && post.rawPostLink ? post.rawPostLink : '')
        }
      });
    }

    if (shouldEvaluatePostContent && contentMatches && meaningAiAccepted) {
      matchedPosts++;
      if (postFilterEnabled) matchedPostIndexes.push(postIndexForFilter);

      const postSearchKeyword = String((post && post.searchKeyword) || vars.findDataCurrentSearchKeyword || '').trim();
      const sourceValues = { phone: [], uid: [], zalo_group: [], post_link: [] };
      if (vars.isFindInPost && vars.isFindPhone) {
        const phones = findPhones(content);
        sourceValues.phone.push(...phones);
        results.phones.push(...phones);
        sourcePost.phones.push(...phones);
        for (const phone of phones) {
          results.phoneProfiles.push({
            phone,
            name: postAuthorNameForLog,
            uid: authorUidFromItem(post),
            url: String(post && post.authorUrl ? post.authorUrl : ''),
            source: 'post',
            ...(postSearchKeyword ? { searchKeyword: postSearchKeyword } : {})
          });
          recordValueKeyword(results, 'phone', phone, postSearchKeyword);
        }
      }
      if (vars.isFindInPost && vars.isFindLinkGroupZalo) {
        const linkGroupZalos = findZaloLinks(content);
        sourceValues.zalo_group.push(...linkGroupZalos);
        results.linkGroupZalos.push(...linkGroupZalos);
        sourcePost.linkGroupZalos.push(...linkGroupZalos);
        for (const link of linkGroupZalos) recordValueKeyword(results, 'zalo', link, postSearchKeyword);
      }
      const authorUid = authorUidFromItem(post);
      if (vars.isFindInPost && vars.isFindUid && authorUid) {
        sourceValues.uid.push(authorUid);
        results.uids.push(authorUid);
        sourcePost.uids.push(authorUid);
        results.uidProfiles.push({
          uid: authorUid,
          name: postAuthorNameForLog,
          url: String(post && post.authorUrl ? post.authorUrl : ''),
          source: 'post',
          ...(postSearchKeyword ? { searchKeyword: postSearchKeyword } : {})
        });
        recordValueKeyword(results, 'uid', authorUid, postSearchKeyword);
      }
      if (vars.isFindPostLink && post && post.postLink) {
        sourceValues.post_link.push(String(post.postLink));
        results.postLinks.push(String(post.postLink));
        sourcePost.postLinks.push(String(post.postLink));
        recordValueKeyword(results, 'postLink', String(post.postLink), postSearchKeyword);
      }
      __fdsPush(results, {
        kind: 'post',
        postKey: __fdsPostKey(post),
        postUrl: String(post && post.postLink ? post.postLink : ''),
        authorName: postAuthorNameForLog,
        authorUid: postAuthorUidForLog,
        authorUrl: String(post && post.authorUrl ? post.authorUrl : ''),
        postContent: content,
        searchKeyword: postSearchKeyword,
        ai: { enabled: isMeaningAiEnabled(), matched: meaningAiCheck.matched === true, reason: meaningAiCheck.reason, logId: meaningAiCheck.logId },
        values: sourceValues
      });
    }
    const newInteractorUid = authorUidFromItem(post);
    if (vars.isFindNewInteractors && vars.isFindUid && newInteractorUid) {
      __fdsPush(results, {
        kind: 'post',
        postKey: __fdsPostKey(post),
        postUrl: String(post && post.postLink ? post.postLink : ''),
        authorName: postAuthorNameForLog,
        authorUid: newInteractorUid,
        authorUrl: String(post && post.authorUrl ? post.authorUrl : ''),
        postContent: content,
        ai: { enabled: false },
        keywordFilter: '',
        values: { uid: [newInteractorUid] }
      });
      results.uids.push(newInteractorUid);
      sourceNewInteractors.uids.push(newInteractorUid);
      results.uidProfiles.push({
        uid: newInteractorUid,
        name: postAuthorNameForLog,
        url: String(post && post.authorUrl ? post.authorUrl : ''),
        source: 'new_interactor'
      });
    }
    const shouldLogPostExtract = (shouldEvaluatePostContent && contentMatches && meaningAiAccepted) || (vars.isFindNewInteractors && vars.isFindUid && newInteractorUid);
    if (shouldLogPostExtract) {
      await helpers.logRunEvent({
        eventType: 'extract_post_data',
        eventName: 'Lấy thông tin bài post',
        targetType: 'post',
        status: 'success',
        isUserVisible: true,
        itemIndex: post && post.index ? post.index : null,
        targetUrl: String(post && post.postLink ? post.postLink : ''),
        message: 'Đã duyệt bài viết' + (post && post.index ? ' #' + post.index : ''),
        extractedData: {
          entity: {
            type: 'post',
            url: String(post && post.postLink ? post.postLink : ''),
            name: postAuthorNameForLog || null,
            uid: postAuthorUidForLog || newInteractorUid || null,
            contentText: content
          },
          filters: buildFilterData(contentMatches, meaningAiCheck),
          values: {
            phones: postPhonesForLog,
            zaloGroupLinks: postZaloLinksForLog,
            postLinks: postLinksForLog,
            uids: unique([postAuthorUidForLog, newInteractorUid].filter(Boolean))
          }
        },
        debugData: {
          postIndex: post && post.index ? post.index : null,
          authorName: postAuthorNameForLog,
          authorUrl: String(post && post.authorUrl ? post.authorUrl : ''),
          rawPostLink: String(post && post.rawPostLink ? post.rawPostLink : ''),
          source: vars.isFindNewInteractors ? 'new_interactors_or_post' : 'post'
        }
      });
    }
  }
}

results.phones = unique(results.phones);
results.linkGroupZalos = unique(results.linkGroupZalos);
results.uids = unique(results.uids);
results.postLinks = unique(results.postLinks);
sourcePost.phones = unique(sourcePost.phones);
sourcePost.linkGroupZalos = unique(sourcePost.linkGroupZalos);
sourcePost.uids = unique(sourcePost.uids);
sourcePost.postLinks = unique(sourcePost.postLinks);
sourceNewInteractors.uids = unique(sourceNewInteractors.uids);

vars.findDataMatchedPostIndexes = unique(matchedPostIndexes);
vars.findDataPostFilterEnabled = postFilterEnabled;

return {
  matchedPosts,
  phones: results.phones,
  linkGroupZalos: results.linkGroupZalos,
  uids: results.uids,
  postLinks: results.postLinks,
  sourceCounts: {
    post: {
      phones: sourcePost.phones.length,
      linkGroupZalos: sourcePost.linkGroupZalos.length,
      uids: sourcePost.uids.length,
      postLinks: sourcePost.postLinks.length
    },
    newInteractors: {
      uids: sourceNewInteractors.uids.length
    }
  }
};
$v757_block$, updated_at = now()
 WHERE id = 2863 AND name = '[engine] fb_extract_data_from_group_posts' AND md5(code) = '38ef61d88cc9ee9d26eb178dd4420848';
UPDATE public.auto_blocks SET code = $v757_block$// Centralized AI find-data filter via ai_using.
const __aiFindDataUsingCode = "fb_collect_group_comments_ai_filter_v2";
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
    model: result.model || '',
    logId: result.logId ?? result.log_id ?? null
  };
};

if (vars.isFindInComment !== true && vars.isFindNewInteractors !== true) {
  vars.findDataComments = [];
  return { commentItems: [] };
}

const selectors = {
  posts: await helpers.element('fb_post_in_uid'),
  commentButton: await helpers.element('fb_comment_in_post_btn'),
  uidInPost: await helpers.element('fb_uid_in_post_in_uid'),
  mostRelevant: await helpers.element('fb_most_relevant_btn'),
  allComments: await helpers.element('fb_all_comments_btn'),
  newestComments: await helpers.element('fb_newest_comments_btn'),
  dialog: await helpers.element('fb_dialog'),
  commentElement: await helpers.element('fb_cmt_element_full'),
  uidInComment: await helpers.element('fb_uid_in_cmt_element'),
  contentInComment: await helpers.element('fb_content_in_cmt_element'),
  closeDialog: await helpers.element('fb_close_dialog_btn')
};
const postLimit = Math.max(1, Number(vars.countPostFindData || 10));
const commentLimit = Math.max(1, Number(vars.countCommentFindData || 30));
const sortType = String(vars.sortTypeComment || 'most_relevant');
const postFilterEnabled = vars.findDataPostFilterEnabled === true;
const matchedPostIndexesForComments = Array.isArray(vars.findDataMatchedPostIndexes)
  ? vars.findDataMatchedPostIndexes.map(value => Math.max(1, Number(value) || 0)).filter(Boolean)
  : [];
const isGroupSearchPass = Boolean(vars.loopItem && typeof vars.loopItem === 'object' && vars.loopItem.mode === 'group_search');
const currentSearchKeyword = isGroupSearchPass
  ? String(vars.loopItem.keyword || vars.findDataCurrentSearchKeyword || '').trim()
  : '';
const collectedPostTargets = isGroupSearchPass && Array.isArray(vars.findDataPosts)
  ? vars.findDataPosts.map((p, idx) => ({
      postIndex: Math.max(1, Number(p && p.index ? p.index : idx + 1)),
      domIndex: typeof (p && p.domIndex) === 'number' ? p.domIndex : idx
    }))
  : null;

const commentResult = await page.evaluate(`
  const selectors = __args[0];
  const postLimit = __args[1];
  const commentLimit = __args[2];
  const sortType = __args[3];
  const postFilterEnabled = __args[4] === true;
  const matchedPostIndexes = new Set((Array.isArray(__args[5]) ? __args[5] : []).map(value => Math.max(1, Number(value) || 0)).filter(Boolean));
  const isGroupSearchPass = __args[6] === true;
  const collectedPostTargets = Array.isArray(__args[7]) ? __args[7] : null;

  function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  function isVisible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function xpathAll(xpath, root) {
    const out = [];
    if (!xpath) return out;
    try {
      const result = document.evaluate(xpath, root || document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
      for (let i = 0; i < result.snapshotLength; i++) out.push(result.snapshotItem(i));
    } catch {}
    return out.filter(Boolean);
  }

  function first(xpath, root) {
    return xpathAll(xpath, root)[0] || null;
  }

  function clickSynthetic(el) {
    if (!el) return false;
    try { el.scrollIntoView({ block: 'center', inline: 'center' }); } catch {}
    const init = { bubbles: true, cancelable: true, view: window };
    try { el.dispatchEvent(new PointerEvent('pointerdown', Object.assign({}, init, { pointerId: 1, pointerType: 'mouse' }))); } catch {}
    try { el.dispatchEvent(new MouseEvent('mousedown', init)); } catch {}
    try { el.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, init, { pointerId: 1, pointerType: 'mouse' }))); } catch {}
    try { el.dispatchEvent(new MouseEvent('mouseup', init)); } catch {}
    try { el.click(); return true; } catch {}
    return false;
  }

  async function waitFor(fn, timeoutMs) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const value = fn();
      if (value) return value;
      await delay(300);
    }
    return null;
  }

  function extractUid(href) {
    if (!href) return '';
    try {
      const url = new URL(href, location.href);
      const id = url.searchParams.get('id');
      if (id) return id;
      const parts = url.pathname.split('/').filter(Boolean);
      const userIndex = parts.indexOf('user');
      if (userIndex >= 0 && parts[userIndex + 1]) return parts[userIndex + 1];
      return parts[parts.length - 1] || '';
    } catch {
      return String(href || '').trim();
    }
  }

  function commentContentOf(comment, authorLink, messageXpath) {
    const candidates = xpathAll(messageXpath, comment)
      .filter(isVisible)
      .filter(el => !authorLink || el !== authorLink && !(el.contains && el.contains(authorLink)))
      .map(el => (el.innerText || el.textContent || '').trim())
      .filter(Boolean);
    return candidates[0] || (comment.innerText || comment.textContent || '').trim();
  }

  // Cùng điều kiện với bước tải bài viết (fb_collect_group_posts), để thứ tự dự phòng khớp nhau.
  function isRealSearchPost(el) {
    if (!isGroupSearchPass) return true;
    if (!el || el.nodeType !== 1) return false;
    if (el.getAttribute('role') === 'article' && !el.querySelector('[data-focus="feed_story"]')) return false;
    if (el.querySelector('[role="status"][aria-label*="Đang tải"], [role="status"][aria-label*="Loading"]')) {
      if (!el.querySelector('[data-focus="feed_story"], h2, h3, h4')) return false;
    }
    if (el.querySelector('[data-focus="feed_story"]')) return true;
    if (xpathAll(selectors.uidInPost, el).some(node => node === el || el.contains(node))) return true;
    if (el.querySelector('[role="button"][aria-label*="Bình luận"], [role="button"][aria-label*="Comment"]')) return true;
    return false;
  }

  // Bài đã lấy ở bước tải bài viết mang dấu data-aka-gs-post = số thứ tự; không còn dấu thì dùng thứ tự trên trang.
  function findCollectedPost(entry, domPosts) {
    try {
      const marked = document.querySelector('[data-aka-gs-post="' + String(entry.postIndex) + '"]');
      if (marked) return marked;
    } catch {}
    return domPosts[entry.domIndex] || null;
  }

  function findCommentButton(postEl) {
    const direct = first(selectors.commentButton, postEl);
    if (direct) return direct;
    if (!isGroupSearchPass) return null;
    const buttons = Array.from(postEl.querySelectorAll('[role="button"]')).filter(isVisible);
    return buttons.find(btn => {
      const aria = String(btn.getAttribute('aria-label') || '').toLowerCase();
      const text = String(btn.innerText || btn.textContent || '').trim().toLowerCase();
      return aria.includes('bình luận') || aria.includes('comment') || text === 'bình luận' || text === 'comment';
    }) || null;
  }

  const rows = [];
  const postCommentStats = [];
  const allDomPosts = xpathAll(selectors.posts).filter(isRealSearchPost);
  const targetEntries = collectedPostTargets
    ? collectedPostTargets.map(entry => ({ postIndex: entry.postIndex, post: findCollectedPost(entry, allDomPosts) })).filter(entry => entry.post)
    : allDomPosts.slice(0, postLimit).map((post, idx) => ({ postIndex: idx + 1, post }));
  for (let p = 0; p < targetEntries.length; p++) {
    const post = targetEntries[p].post;
    const currentPostIndex = targetEntries[p].postIndex;
    const postStat = {
      postIndex: currentPostIndex,
      opened: false,
      sorted: sortType === 'most_relevant',
      commentsCount: 0,
      error: '',
      filteredByPostContent: false
    };
    if (postFilterEnabled && !matchedPostIndexes.has(currentPostIndex)) {
      postStat.filteredByPostContent = true;
      postStat.error = 'Không đạt điều kiện nội dung bài viết';
      postCommentStats.push(postStat);
      continue;
    }
    try {
      post.scrollIntoView(true);
      await delay(700);
      const button = findCommentButton(post);
      if (!button) {
        postStat.error = 'Không tìm thấy nút comment';
        continue;
      }
      clickSynthetic(button);
      postStat.opened = true;
      await delay(2000);

      let root = await waitFor(() => first(selectors.dialog, document), 5000);
      if (!root) root = document.documentElement;

      if (sortType !== 'most_relevant') {
        postStat.sorted = false;
        const sortButton = first(selectors.mostRelevant, root) || first(selectors.mostRelevant, document);
        if (sortButton) {
          clickSynthetic(sortButton);
          await delay(800);
          const optionXpath = sortType === 'newest' ? selectors.newestComments : selectors.allComments;
          const option = first(optionXpath, document);
          if (option) {
            clickSynthetic(option);
            postStat.sorted = true;
            await delay(2000);
          } else {
            postStat.error = 'Không tìm thấy lựa chọn sắp xếp comment';
          }
        } else {
          postStat.error = 'Không tìm thấy nút sắp xếp comment';
        }
      }

      let comments = xpathAll(selectors.commentElement, root);
      const startedAt = Date.now();
      let stableCount = 0;
      while (comments.length < commentLimit && Date.now() - startedAt < 90 * 1000 && stableCount < 3) {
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
        rows.push({
          postIndex: currentPostIndex,
          commentIndex: i + 1,
          content,
          authorName,
          authorUrl: href,
          authorUid: extractUid(href)
        });
      });
    } catch (err) {
      postStat.error = err && err.message ? err.message : String(err || 'Lỗi mở comment');
    } finally {
      const closeButton = first(selectors.closeDialog, document);
      if (closeButton) {
        clickSynthetic(closeButton);
        await delay(1000);
      }
      postCommentStats.push(postStat);
    }
  }

  return { rows, postCommentStats };
`, selectors, postLimit, commentLimit, sortType, postFilterEnabled, matchedPostIndexesForComments, isGroupSearchPass, collectedPostTargets);

const commentItems = Array.isArray(commentResult)
  ? commentResult
  : (commentResult && Array.isArray(commentResult.rows) ? commentResult.rows : []);
const commentPostStats = commentResult && Array.isArray(commentResult.postCommentStats)
  ? commentResult.postCommentStats
  : [];
vars.findDataComments = commentItems;
helpers.log('Đã tải ' + vars.findDataComments.length + ' comment trong group');

function ensureResults() {
  if (!vars.findDataResults || typeof vars.findDataResults !== 'object') {
    vars.findDataResults = {};
  }
  const results = vars.findDataResults;
  if (!Array.isArray(results.phones)) results.phones = [];
  if (!Array.isArray(results.linkGroupZalos)) results.linkGroupZalos = [];
  if (!Array.isArray(results.uids)) results.uids = [];
  if (!Array.isArray(results.uidProfiles)) results.uidProfiles = [];
  if (!Array.isArray(results.phoneProfiles)) results.phoneProfiles = [];
  if (!Array.isArray(results.postLinks)) results.postLinks = [];
  if (!Array.isArray(results.groupMembers)) results.groupMembers = [];
  if (!Array.isArray(results.sources)) results.sources = [];
  if (!results.sourceData || typeof results.sourceData !== 'object') results.sourceData = {};
  if (!results.sourceData.comment || typeof results.sourceData.comment !== 'object') results.sourceData.comment = {};
  if (!Array.isArray(results.sourceData.comment.phones)) results.sourceData.comment.phones = [];
  if (!Array.isArray(results.sourceData.comment.linkGroupZalos)) results.sourceData.comment.linkGroupZalos = [];
  if (!Array.isArray(results.sourceData.comment.uids)) results.sourceData.comment.uids = [];
  if (!results.sourceData.newInteractors || typeof results.sourceData.newInteractors !== 'object') results.sourceData.newInteractors = {};
  if (!Array.isArray(results.sourceData.newInteractors.uids)) results.sourceData.newInteractors.uids = [];
  if (!results.valueKeywords || typeof results.valueKeywords !== 'object') results.valueKeywords = {};
  if (!results.valueKeywords.phone || typeof results.valueKeywords.phone !== 'object') results.valueKeywords.phone = {};
  if (!results.valueKeywords.uid || typeof results.valueKeywords.uid !== 'object') results.valueKeywords.uid = {};
  if (!results.valueKeywords.zalo || typeof results.valueKeywords.zalo !== 'object') results.valueKeywords.zalo = {};
  if (!results.valueKeywords.postLink || typeof results.valueKeywords.postLink !== 'object') results.valueKeywords.postLink = {};
  return results;
}

// Nguồn của data (V755): mỗi bài / comment đã ra data một mục, bộ lập lịch ghi vào DB sau lượt chạy.
function __fdsPostKey(post) {
  const fromDedup = String((post && post.dedupKey) || '').trim();
  if (fromDedup) return fromDedup.slice(0, 300);
  const link = String((post && (post.postLink || post.rawPostLink)) || '').trim().replace(/\/+$/g, '').toLowerCase();
  if (link && !link.includes('/search/?') && !link.includes('/search?')) return ('link:' + link).slice(0, 300);
  return '';
}
function __fdsCleanValues(values) {
  const out = {};
  for (const kind of ['phone', 'uid', 'zalo_group', 'post_link']) {
    const list = Array.isArray(values && values[kind]) ? values[kind] : [];
    const clean = Array.from(new Set(list.map(v => String(v || '').trim()).filter(Boolean))).slice(0, 100);
    if (clean.length > 0) out[kind] = clean;
  }
  return out;
}
function __fdsPush(results, entry) {
  if (!results || !entry) return;
  if (!Array.isArray(results.sources)) results.sources = [];
  const values = __fdsCleanValues(entry.values);
  if (Object.keys(values).length === 0 || results.sources.length >= 300) return;
  const keywordEnabled = vars.isFindPostByKeywords === true && String(vars.postKeywords || '').trim().length > 0;
  const ai = entry.ai && typeof entry.ai === 'object' ? entry.ai : null;
  results.sources.push({
    kind: entry.kind,
    postKey: String(entry.postKey || '').slice(0, 300) || undefined,
    commentKey: entry.commentKey ? String(entry.commentKey).slice(0, 280) : undefined,
    containerKind: 'group',
    containerName: String(vars.inputDataName || (vars.findDataResults && vars.findDataResults.groupName) || '').trim().slice(0, 500) || undefined,
    containerUrl: String(vars.findDataGroupUrl || '').trim() || undefined,
    postUrl: String(entry.postUrl || '').trim() || undefined,
    commentUrl: String(entry.commentUrl || '').trim() || undefined,
    authorName: String(entry.authorName || '').trim() || undefined,
    authorUid: String(entry.authorUid || '').trim() || undefined,
    authorUrl: String(entry.authorUrl || '').trim() || undefined,
    postContent: String(entry.postContent || '').slice(0, 20000) || undefined,
    commentContent: entry.commentContent ? String(entry.commentContent).slice(0, 20000) : undefined,
    searchKeyword: String(entry.searchKeyword || '').trim() || undefined,
    keywordFilter: entry.keywordFilter !== undefined ? (entry.keywordFilter || undefined) : (keywordEnabled ? String(vars.postKeywords || '').trim() : undefined),
    aiPrompt: ai && ai.enabled ? (String(ai.prompt !== undefined ? ai.prompt : vars.postContentAI || '').trim() || undefined) : undefined,
    aiMatched: ai && ai.enabled ? (ai.matched === true) : undefined,
    aiReason: ai && ai.enabled ? (String(ai.reason || '').trim().slice(0, 4000) || undefined) : undefined,
    aiLogId: ai && ai.enabled && ai.logId ? ai.logId : undefined,
    values
  });
}

function recordValueKeyword(results, bucketName, rawValue, keyword) {
  const kw = String(keyword || '').trim();
  const val = String(rawValue || '').trim();
  if (!kw || !val || !results || !results.valueKeywords) return;
  const bucket = results.valueKeywords[bucketName];
  if (!bucket || typeof bucket !== 'object') return;
  const key = bucketName === 'phone'
    ? val.replace(/[\s.\-()+]/g, '').toLowerCase()
    : bucketName === 'postLink'
      ? val.replace(/\/+$/g, '').toLowerCase()
      : val.toLowerCase();
  if (!key) return;
  if (!Array.isArray(bucket[key])) bucket[key] = [];
  if (!bucket[key].includes(kw)) bucket[key].push(kw);
}

function normalizeKeywordText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

function keywordList() {
  return String(vars.commentKeywords || '')
    .split(',')
    .map(x => normalizeKeywordText(x.trim()))
    .filter(Boolean);
}

function matchesContent(text) {
  if (!vars.isFindCommentByKeywords) return true;
  const words = keywordList();
  if (words.length === 0) return true;
  const haystack = normalizeKeywordText(text);
  return words.some(word => haystack.includes(word));
}

function isMeaningAiEnabled() {
  return vars.isFindCommentByContentAI === true && String(vars.commentContentAI || '').trim().length > 0;
}

function createEmptyMeaningAiCheck() {
  return {
    ok: true,
    matched: true,
    checkResult: '',
    prompt: String(vars.commentContentAI || ''),
    finalPrompt: '',
    rawResult: '',
    reason: '',
    error: ''
  };
}

function normalizeMeaningAiCheck(result) {
  if (result && result.unsupported) {
    return {
      ok: false,
      matched: false,
      checkResult: 'error',
      prompt: String(vars.commentContentAI || ''),
      finalPrompt: '',
      rawResult: '',
      reason: 'Runtime chưa hỗ trợ helper callAIUsing',
      error: 'Runtime chưa hỗ trợ helper callAIUsing'
    };
  }
  const raw = result && typeof result === 'object' ? result : {};
  const checkResult = String(raw.checkResult || raw.check_result || (raw.ok === true ? (raw.matched === true ? 'matched' : 'not_matched') : 'error'));
  return {
    ok: raw.ok === true,
    matched: raw.matched === true,
    checkResult,
    prompt: String(raw.prompt || vars.commentContentAI || ''),
    finalPrompt: String(raw.finalPrompt || raw.final_prompt || ''),
    rawResult: String(raw.rawResult || raw.raw_result || ''),
    reason: String(raw.reason || raw.error || ''),
    error: String(raw.error || ''),
    logId: raw.logId ?? null
  };
}

async function checkMeaningAi(content, entityType) {
  if (!isMeaningAiEnabled()) return createEmptyMeaningAiCheck();
  const result = await checkMeaningAI({
    contentText: String(content || ''),
    prompt: String(vars.commentContentAI || ''),
    entityType
  });
  return normalizeMeaningAiCheck(result);
}

function isMeaningAiAccepted(aiCheck) {
  return !isMeaningAiEnabled() || (aiCheck && aiCheck.ok === true && aiCheck.matched === true);
}

function isMeaningAiFailed(aiCheck) {
  return isMeaningAiEnabled() && (!aiCheck || aiCheck.ok !== true);
}

function getMeaningAiMessage(aiCheck) {
  if (isMeaningAiFailed(aiCheck)) return 'Lỗi kiểm tra ý nghĩa AI: ' + String(aiCheck && (aiCheck.error || aiCheck.reason) ? (aiCheck.error || aiCheck.reason) : 'Không rõ nguyên nhân');
  if (isMeaningAiEnabled() && aiCheck && aiCheck.matched !== true) return 'Không đúng ý nghĩa AI';
  return 'Đúng ý nghĩa AI';
}

function buildFilterData(matchedKeyword, aiCheck) {
  const keywordEnabled = vars.isFindCommentByKeywords === true && String(vars.commentKeywords || '').trim().length > 0;
  const rawResult = String(aiCheck && aiCheck.rawResult ? aiCheck.rawResult : '');
  const reason = String(aiCheck && aiCheck.reason ? aiCheck.reason : '');
  return {
    keywordEnabled,
    keyword: keywordEnabled ? String(vars.commentKeywords || '') : null,
    matchedKeyword: keywordEnabled ? matchedKeyword : null,
    aiPrompt: String(vars.commentContentAI || '') || null,
    aiFinalPrompt: String(aiCheck && aiCheck.finalPrompt ? aiCheck.finalPrompt : ''),
    aiRawResult: rawResult,
    aiCheckResult: String(aiCheck && aiCheck.checkResult ? aiCheck.checkResult : ''),
    aiMatched: aiCheck && typeof aiCheck.matched === 'boolean' ? aiCheck.matched : null,
    aiReason: reason || null,
    aiResult: rawResult || null
  };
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

function unique(arr) {
  return Array.from(new Set((arr || []).map(x => String(x || '').trim()).filter(Boolean)));
}

function authorUidFromItem(item) {
  const rawHref = String(item && item.authorUrl ? item.authorUrl : '').trim();
  const fallbackUid = String(item && item.authorUid ? item.authorUid : '').trim();

  try {
    const url = new URL(rawHref, 'https://www.facebook.com');
    const parts = url.pathname
      .split('/')
      .map(part => {
        try { return decodeURIComponent(part); } catch { return part; }
      })
      .map(part => part.trim())
      .filter(Boolean);
    const lowerParts = parts.map(part => part.toLowerCase());
    const firstPathPart = lowerParts[0] || '';

    if (firstPathPart === 'profile.php') {
      const id = url.searchParams.get('id');
      return id ? id.trim() : '';
    }

    const userIndex = lowerParts.indexOf('user');
    if (userIndex >= 0 && parts[userIndex + 1]) return parts[userIndex + 1];

    const mpIndex = lowerParts.indexOf('marketplace');
    if (mpIndex >= 0 && lowerParts[mpIndex + 1] === 'profile' && parts[mpIndex + 2]) return parts[mpIndex + 2];

    if (firstPathPart === 'groups') return '';

    const blockedPathParts = new Set(['posts', 'permalink', 'permalink.php', 'story.php', 'photo.php', 'photos', 'watch', 'reel', 'videos', 'video.php']);
    if (lowerParts.some(part => blockedPathParts.has(part))) return '';

    if (parts.length === 1 && parts[0]) return parts[0];
  } catch {}

  return fallbackUid;
}

const results = ensureResults();
const sourceComment = results.sourceData.comment;
const sourceNewInteractors = results.sourceData.newInteractors;
const commentSourcePosts = Array.isArray(vars.findDataPosts) ? vars.findDataPosts : [];
const commentsByPost = new Map();
for (const comment of vars.findDataComments) {
  const postIndex = Math.max(1, Number(comment && comment.postIndex ? comment.postIndex : 0));
  if (!commentsByPost.has(postIndex)) commentsByPost.set(postIndex, []);
  commentsByPost.get(postIndex).push(comment);
}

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

  commentLogEvents.push({
    eventType: 'open_comments',
    eventName: 'Mở comment',
    targetType: 'comment',
    status: opened ? 'success' : 'skipped',
    isUserVisible: false,
    xpath: selectors.commentButton,
    itemIndex: postIndex,
    targetUrl: postUrl,
    message: opened ? 'Đã mở comment của bài post #' + postIndex : 'Bỏ qua mở comment của bài post #' + postIndex,
    debugData: { postLimit, commentLimit, sortType, postIndex, postUrl, error }
  });

  if (sortType !== 'most_relevant' && opened) {
    commentLogEvents.push({
      eventType: 'sort_comments',
      eventName: 'Sắp xếp comment',
      targetType: 'comment',
      status: sorted ? 'success' : 'failed',
      isUserVisible: false,
      itemIndex: postIndex,
      targetUrl: postUrl,
      message: sorted ? 'Đã đổi sắp xếp comment của bài post #' + postIndex : (error || 'Không sắp xếp được comment của bài post #' + postIndex),
      debugData: {
        sortType,
        postIndex,
        postUrl,
        error,
        selectors: {
          sortButton: selectors.mostRelevant,
          allComments: selectors.allComments,
          newestComments: selectors.newestComments
        }
      }
    });
  }

  commentLogEvents.push({
    eventType: 'collect_comments',
    eventName: 'Lấy danh sách comment',
    targetType: 'comment',
    status: opened ? 'success' : 'skipped',
    isUserVisible: true,
    xpath: selectors.commentElement,
    elementCount: commentsCount,
    itemIndex: postIndex,
    targetUrl: postUrl,
    message: 'Bài post #' + postIndex + ': lấy được ' + commentsCount + ' comment',
    debugData: { postLimit, commentLimit, sortType, postIndex, postUrl, error }
  });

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

    if (vars.isFindInComment && contentMatches && !meaningAiAccepted) {
      commentLogEvents.push({
        eventType: 'extract_comment_data',
        eventName: 'Lấy thông tin comment',
        targetType: 'comment',
        status: isMeaningAiFailed(meaningAiCheck) ? 'failed' : 'skipped',
        isUserVisible: true,
        itemIndex: Math.max(1, Number(comment && comment.commentIndex ? comment.commentIndex : 0)),
        targetUrl: String(comment && comment.authorUrl ? comment.authorUrl : ''),
        message: getMeaningAiMessage(meaningAiCheck),
        extractedData: {
          entity: {
            type: 'comment',
            url: String(comment && comment.authorUrl ? comment.authorUrl : ''),
            name: String(comment && comment.authorName ? comment.authorName : '').trim() || null,
            uid: authorUidFromItem(comment) || null,
            contentText: content
          },
          filters: buildFilterData(true, meaningAiCheck),
          values: {
            phones: findPhones(content),
            zaloGroupLinks: findZaloLinks(content),
            postLinks: postUrl ? [postUrl] : [],
            uids: unique([authorUidFromItem(comment)].filter(Boolean))
          }
        },
        debugData: {
          postIndex,
          commentIndexInPost: Math.max(1, Number(comment && comment.commentIndex ? comment.commentIndex : 0)),
          postUrl,
          authorName: String(comment && comment.authorName ? comment.authorName : '').trim(),
          authorUrl: String(comment && comment.authorUrl ? comment.authorUrl : '')
        }
      });
    }

    if (vars.isFindInComment && contentMatches && meaningAiAccepted) {
      matchedComments++;
      const commentSearchKeyword = String((sourcePost && sourcePost.searchKeyword) || currentSearchKeyword || '').trim();
      const sourceValues = { phone: [], uid: [], zalo_group: [] };
      if (vars.isFindPhone) {
        sourceValues.phone.push(...commentPhonesForLog);
        results.phones.push(...commentPhonesForLog);
        sourceComment.phones.push(...commentPhonesForLog);
        for (const phone of commentPhonesForLog) {
          results.phoneProfiles.push({
            phone,
            name: commentAuthorNameForLog,
            uid: commentAuthorUidForLog,
            url: String(comment && comment.authorUrl ? comment.authorUrl : ''),
            source: 'comment',
            ...(commentSearchKeyword ? { searchKeyword: commentSearchKeyword } : {})
          });
          recordValueKeyword(results, 'phone', phone, commentSearchKeyword);
        }
      }
      if (vars.isFindLinkGroupZalo) {
        sourceValues.zalo_group.push(...commentZaloLinksForLog);
        results.linkGroupZalos.push(...commentZaloLinksForLog);
        sourceComment.linkGroupZalos.push(...commentZaloLinksForLog);
        for (const link of commentZaloLinksForLog) recordValueKeyword(results, 'zalo', link, commentSearchKeyword);
      }
      if (vars.isFindUid && commentAuthorUidForLog) {
        sourceValues.uid.push(commentAuthorUidForLog);
        results.uids.push(commentAuthorUidForLog);
        sourceComment.uids.push(commentAuthorUidForLog);
        results.uidProfiles.push({
          uid: commentAuthorUidForLog,
          name: commentAuthorNameForLog,
          url: String(comment && comment.authorUrl ? comment.authorUrl : ''),
          source: 'comment',
          ...(commentSearchKeyword ? { searchKeyword: commentSearchKeyword } : {})
        });
        recordValueKeyword(results, 'uid', commentAuthorUidForLog, commentSearchKeyword);
      }
      __fdsPush(results, {
        kind: 'comment',
        postKey: __fdsPostKey(sourcePost),
        postUrl,
        authorName: commentAuthorNameForLog,
        authorUid: commentAuthorUidForLog,
        authorUrl: String(comment && comment.authorUrl ? comment.authorUrl : ''),
        postContent: String(sourcePost && sourcePost.content ? sourcePost.content : ''),
        commentContent: content,
        searchKeyword: commentSearchKeyword,
        keywordFilter: vars.isFindCommentByKeywords === true ? String(vars.commentKeywords || '').trim() : '',
        ai: { enabled: isMeaningAiEnabled(), prompt: String(vars.commentContentAI || ''), matched: meaningAiCheck.matched === true, reason: meaningAiCheck.reason, logId: meaningAiCheck.logId },
        values: sourceValues
      });
    }

    const newInteractorUid = authorUidFromItem(comment);
    if (vars.isFindNewInteractors && vars.isFindUid && newInteractorUid) {
      __fdsPush(results, {
        kind: 'comment',
        postKey: __fdsPostKey(sourcePost),
        postUrl,
        authorName: commentAuthorNameForLog,
        authorUid: newInteractorUid,
        authorUrl: String(comment && comment.authorUrl ? comment.authorUrl : ''),
        postContent: String(sourcePost && sourcePost.content ? sourcePost.content : ''),
        commentContent: content,
        keywordFilter: '',
        ai: { enabled: false },
        values: { uid: [newInteractorUid] }
      });
      results.uids.push(newInteractorUid);
      sourceNewInteractors.uids.push(newInteractorUid);
      results.uidProfiles.push({
        uid: newInteractorUid,
        name: commentAuthorNameForLog,
        url: String(comment && comment.authorUrl ? comment.authorUrl : ''),
        source: 'new_interactor'
      });
    }

    const shouldLogCommentSuccess = (vars.isFindInComment && contentMatches && meaningAiAccepted) || (vars.isFindNewInteractors && vars.isFindUid && newInteractorUid);
    const commentIndexInPost = Math.max(1, Number(comment && comment.commentIndex ? comment.commentIndex : 0));
    const authorUrl = String(comment && comment.authorUrl ? comment.authorUrl : '');

    if (shouldLogCommentSuccess) {
      commentLogEvents.push({
        eventType: 'extract_comment_data',
        eventName: 'Lấy thông tin comment',
        targetType: 'comment',
        status: 'success',
        isUserVisible: true,
        itemIndex: commentIndexInPost,
        targetUrl: authorUrl,
        message: 'Đã duyệt comment #' + commentIndexInPost,
        extractedData: {
          entity: {
            type: 'comment',
            url: authorUrl,
            name: commentAuthorNameForLog || null,
            uid: commentAuthorUidForLog || newInteractorUid || null,
            contentText: content
          },
          filters: buildFilterData(contentMatches, meaningAiCheck),
          values: {
            phones: commentPhonesForLog,
            zaloGroupLinks: commentZaloLinksForLog,
            postLinks: commentPostLinksForLog,
            uids: unique([commentAuthorUidForLog, newInteractorUid].filter(Boolean))
          }
        },
        debugData: {
          postIndex,
          commentIndexInPost,
          globalCommentIndex,
          postUrl,
          authorName: commentAuthorNameForLog,
          authorUrl,
          source: vars.isFindNewInteractors ? 'new_interactors_or_comment' : 'comment'
        }
      });
    } else if (vars.isFindInComment && !contentMatches) {
      commentLogEvents.push({
        eventType: 'extract_comment_data',
        eventName: 'Lấy thông tin comment',
        targetType: 'comment',
        status: 'skipped',
        isUserVisible: true,
        itemIndex: commentIndexInPost,
        targetUrl: authorUrl,
        message: 'Không chứa keyword',
        extractedData: {
          entity: {
            type: 'comment',
            url: authorUrl,
            name: commentAuthorNameForLog || null,
            uid: commentAuthorUidForLog || null,
            contentText: content
          },
          filters: buildFilterData(false, createEmptyMeaningAiCheck()),
          values: {
            phones: commentPhonesForLog,
            zaloGroupLinks: commentZaloLinksForLog,
            postLinks: commentPostLinksForLog,
            uids: unique([commentAuthorUidForLog].filter(Boolean))
          }
        },
        debugData: { postIndex, commentIndexInPost, globalCommentIndex, postUrl, authorName: commentAuthorNameForLog, authorUrl }
      });
    }
  }
}

if (commentLogEvents.length === 0) {
  commentLogEvents.push({
    eventType: 'collect_comments',
    eventName: 'Lấy danh sách comment',
    targetType: 'comment',
    status: 'skipped',
    isUserVisible: true,
    xpath: selectors.commentElement,
    elementCount: 0,
    message: 'Không thấy bài post để lấy comment',
    debugData: { postLimit, commentLimit, sortType }
  });
}

results.phones = unique(results.phones);
results.linkGroupZalos = unique(results.linkGroupZalos);
results.uids = unique(results.uids);
sourceComment.phones = unique(sourceComment.phones);
sourceComment.linkGroupZalos = unique(sourceComment.linkGroupZalos);
sourceComment.uids = unique(sourceComment.uids);
sourceNewInteractors.uids = unique(sourceNewInteractors.uids);

commentLogEvents.push({
  eventType: 'collect_comments_summary',
  eventName: 'Tổng kết comment',
  targetType: 'comment',
  status: 'success',
  isUserVisible: true,
  xpath: selectors.commentElement,
  elementCount: vars.findDataComments.length,
  message: 'Tổng cộng lấy được ' + vars.findDataComments.length + ' comment từ ' + commentPostStats.length + ' bài post',
  debugData: { postLimit, commentLimit, sortType, postCount: commentPostStats.length }
});

await helpers.logRunEvents(commentLogEvents);
return {
  commentItems: vars.findDataComments,
  commentPostStats,
  matchedComments,
  phones: results.phones,
  linkGroupZalos: results.linkGroupZalos,
  uids: results.uids,
  sourceCounts: {
    comment: {
      phones: sourceComment.phones.length,
      linkGroupZalos: sourceComment.linkGroupZalos.length,
      uids: sourceComment.uids.length
    },
    newInteractors: {
      uids: sourceNewInteractors.uids.length
    }
  }
};$v757_block$, updated_at = now()
 WHERE id = 2864 AND name = '[engine] fb_collect_group_comments' AND md5(code) = '7cf9bad96d20dced730275dcdb55bd60';
UPDATE public.auto_blocks SET code = $v757_block$
function unique(arr) {
  return Array.from(new Set((arr || []).map(x => String(x || '').trim()).filter(Boolean)));
}

function uniqueMembers(arr) {
  const seen = new Set();
  const out = [];
  for (const item of arr || []) {
    if (!item || typeof item !== 'object') continue;
    const uid = String(item.uid || '').trim();
    if (!uid || seen.has(uid)) continue;
    const name = String(item.name || '').trim();
    if (!name) continue;
    seen.add(uid);
    out.push({
      uid,
      name,
      url: String(item.url || '').trim()
    });
  }
  return out;
}

function uniqueUidProfiles(arr, allowedUids) {
  const allowed = new Set(unique(allowedUids));
  const map = new Map();
  for (const item of arr || []) {
    if (!item || typeof item !== 'object') continue;
    const uid = String(item.uid || '').trim();
    if (!uid || !allowed.has(uid)) continue;
    const current = map.get(uid) || { uid, name: '', url: '', source: '', searchKeyword: '' };
    const nextSearchKeyword = current.searchKeyword || String(item.searchKeyword || '').trim();
    map.set(uid, {
      uid,
      name: current.name || String(item.name || '').trim(),
      url: current.url || String(item.url || '').trim(),
      source: current.source || String(item.source || '').trim(),
      ...(nextSearchKeyword ? { searchKeyword: nextSearchKeyword } : {})
    });
  }
  return Array.from(map.values());
}

function uniquePhoneProfiles(arr, allowedPhones) {
  const allowed = new Set(unique(allowedPhones).map(phone => phone.toLowerCase()));
  const map = new Map();
  for (const item of arr || []) {
    if (!item || typeof item !== 'object') continue;
    const phone = String(item.phone || '').trim();
    const key = phone.toLowerCase();
    if (!phone || !allowed.has(key)) continue;
    const current = map.get(key) || { phone, name: '', uid: '', url: '', source: '', searchKeyword: '' };
    const nextSearchKeyword = current.searchKeyword || String(item.searchKeyword || '').trim();
    map.set(key, {
      phone: current.phone || phone,
      name: current.name || String(item.name || '').trim(),
      uid: current.uid || String(item.uid || '').trim(),
      url: current.url || String(item.url || '').trim(),
      source: current.source || String(item.source || '').trim(),
      ...(nextSearchKeyword ? { searchKeyword: nextSearchKeyword } : {})
    });
  }
  return Array.from(map.values());
}

function ensureSourceData(results) {
  if (!results.sourceData || typeof results.sourceData !== 'object') results.sourceData = {};
  if (!results.sourceData.post || typeof results.sourceData.post !== 'object') results.sourceData.post = {};
  if (!Array.isArray(results.sourceData.post.phones)) results.sourceData.post.phones = [];
  if (!Array.isArray(results.sourceData.post.linkGroupZalos)) results.sourceData.post.linkGroupZalos = [];
  if (!Array.isArray(results.sourceData.post.uids)) results.sourceData.post.uids = [];
  if (!Array.isArray(results.sourceData.post.postLinks)) results.sourceData.post.postLinks = [];
  if (!results.sourceData.comment || typeof results.sourceData.comment !== 'object') results.sourceData.comment = {};
  if (!Array.isArray(results.sourceData.comment.phones)) results.sourceData.comment.phones = [];
  if (!Array.isArray(results.sourceData.comment.linkGroupZalos)) results.sourceData.comment.linkGroupZalos = [];
  if (!Array.isArray(results.sourceData.comment.uids)) results.sourceData.comment.uids = [];
  if (!results.sourceData.groupMembers || typeof results.sourceData.groupMembers !== 'object') results.sourceData.groupMembers = {};
  if (!Array.isArray(results.sourceData.groupMembers.uids)) results.sourceData.groupMembers.uids = [];
  if (!results.sourceData.newInteractors || typeof results.sourceData.newInteractors !== 'object') results.sourceData.newInteractors = {};
  if (!Array.isArray(results.sourceData.newInteractors.uids)) results.sourceData.newInteractors.uids = [];
  return results.sourceData;
}

const results = vars.findDataResults || { phones: [], linkGroupZalos: [], uids: [], postLinks: [], groupMembers: [] };
const groupMembers = uniqueMembers(results.groupMembers || vars.findDataGroupMembers || []);
const groupMemberUids = unique(groupMembers.map(member => member.uid));
const sourceData = ensureSourceData(results);
sourceData.groupMembers.uids = unique([...(sourceData.groupMembers.uids || []), ...groupMemberUids]);

const phones = unique(results.phones);
const linkGroupZalos = unique(results.linkGroupZalos);
const uids = unique([...(results.uids || []), ...groupMemberUids]);
const postLinks = unique(results.postLinks);
const uidProfiles = uniqueUidProfiles(results.uidProfiles, uids);
const phoneProfiles = uniquePhoneProfiles(results.phoneProfiles, phones);
const valueKeywords = results.valueKeywords && typeof results.valueKeywords === 'object' ? results.valueKeywords : undefined;
const groupSearchKeywords = Array.isArray(results.groupSearchKeywords) ? unique(results.groupSearchKeywords) : [];
// Nguồn của data (bài / comment đã ra data) và bài đã đọc khi tìm từ khóa, cho bộ lập lịch ghi DB (V755).
const sources = Array.isArray(results.sources) ? results.sources.slice(0, 300) : [];
const isGroupSearchRun = Array.isArray(vars.findDataGroupPasses) && vars.findDataGroupPasses.length > 0
  && vars.findDataGroupPasses[0] && vars.findDataGroupPasses[0].mode === 'group_search';
const seenPostKeys = isGroupSearchRun && vars.findDataGroupSearchState && vars.findDataGroupSearchState.seenPostKeys
  && typeof vars.findDataGroupSearchState.seenPostKeys === 'object'
  ? Object.keys(vars.findDataGroupSearchState.seenPostKeys).filter(Boolean).slice(0, 3000)
  : [];
const sourceCounts = {
  post: {
    phones: sourceData.post.phones.length,
    linkGroupZalos: sourceData.post.linkGroupZalos.length,
    uids: sourceData.post.uids.length,
    postLinks: sourceData.post.postLinks.length
  },
  comment: {
    phones: sourceData.comment.phones.length,
    linkGroupZalos: sourceData.comment.linkGroupZalos.length,
    uids: sourceData.comment.uids.length
  },
  groupMembers: {
    uids: sourceData.groupMembers.uids.length
  },
  newInteractors: {
    uids: sourceData.newInteractors.uids.length
  }
};
const total = phones.length + linkGroupZalos.length + uids.length + postLinks.length;
const notes = [];
if (vars.isFindPhone) notes.push('Đã tìm được ' + phones.length + ' số điện thoại');
if (vars.isFindLinkGroupZalo) notes.push('Đã tìm được ' + linkGroupZalos.length + ' link group Zalo');
if (vars.isFindUid) notes.push('Đã tìm được ' + uids.length + ' UID');
if (vars.isFindPostLink) notes.push('Đã tìm được ' + postLinks.length + ' link bài post');
const message = notes.join(' - ') || 'Không có loại data nào được chọn';

vars.findDataResults = { phones, linkGroupZalos, uids, postLinks, groupMembers, uidProfiles, phoneProfiles, valueKeywords, groupSearchKeywords, sourceData, sourceCounts };
helpers.log(message);
await helpers.logRunEvent({
  eventType: 'find_data_source_summary',
  eventName: 'Tổng kết tìm data',
  targetType: 'group',
  status: 'success',
  isUserVisible: true,
  targetUrl: String(vars.findDataGroupUrl || vars.targetUrl || vars.inputDataUid || ''),
  elementCount: total,
  message,
  extractedData: {
    entity: {
      type: 'group',
      url: String(vars.findDataGroupUrl || vars.targetUrl || vars.inputDataUid || ''),
      name: String(vars.inputDataName || (vars.findDataResults && vars.findDataResults.groupName) || ''),
      uid: String(vars.inputDataUid || ''),
      contentText: ''
    },
    filters: {
      keywordEnabled: false,
      keyword: null,
      matchedKeyword: null,
      aiPrompt: null,
      aiFinalPrompt: '',
      aiRawResult: '',
      aiCheckResult: '',
      aiMatched: null,
      aiReason: null,
      aiResult: null
    },
    values: {
      phones,
      zaloGroupLinks: linkGroupZalos,
      postLinks,
      uids,
      groupMembers,
      uidProfiles,
      phoneProfiles
    }
  },
  debugData: { sourceCounts }
});

return {
  ok: true,
  groupUrl: vars.findDataGroupUrl || vars.targetUrl || vars.inputDataUid || '',
  phones,
  linkGroupZalos,
  uids,
  postLinks,
  groupMembers,
  uidProfiles,
  phoneProfiles,
  ...(valueKeywords ? { valueKeywords } : {}),
  ...(groupSearchKeywords.length > 0 ? { groupSearchKeywords } : {}),
  ...(sources.length > 0 ? { sources } : {}),
  ...(seenPostKeys.length > 0 ? { seenPostKeys } : {}),
  sourceCounts,
  total,
  message
};
$v757_block$, updated_at = now()
 WHERE id = 2866 AND name = '[engine] fb_find_group_data_summary' AND md5(code) = 'e922fd11435a913ca57a93ae17211a4b';
UPDATE public.auto_blocks SET code = $v757_block$const pass = vars.loopItem && typeof vars.loopItem === 'object' ? vars.loopItem : null;
if (!pass || pass.mode !== 'group_search') {
  vars.findDataCurrentSearchKeyword = '';
  return { skipped: true, mode: 'feed' };
}

const keyword = String(pass.keyword || '').trim();
if (!keyword) {
  vars.findDataCurrentSearchKeyword = '';
  return { skipped: true, mode: 'group_search', reason: 'empty_keyword' };
}

const groupUrl = String(vars.findDataGroupUrl || '').replace(/\/+$/g, '');

// Tên group: dòng data nhập bằng link không có tên, đọc tên trên trang để nguồn data hiện tên thay cho link. Tiêu đề tab của trang group
// và trang tìm kiếm trong group là "(N) <tên group> | Facebook" (thẻ h1 trên trang tìm kiếm là "Đoạn chat" nên không dùng). Không ở trang group thì bỏ.
async function readGroupNameFromPage() {
  try {
    const name = await page.evaluate(`
      if (!/^\\/groups\\//.test(location.pathname)) return '';
      const title = String(document.title || '').replace(/\\s+/g, ' ').trim()
        .replace(/^\\(\\d+\\+?\\)\\s*/, '').replace(/\\s*\\|\\s*Facebook\\s*$/i, '');
      return title && !/^facebook$/i.test(title) ? title.slice(0, 300) : '';
    `);
    return String(name || '').trim();
  } catch {
    return '';
  }
}
if (!groupUrl) throw new Error('Thiếu đường dẫn group để tìm theo từ khóa');

const passIndex = Math.max(1, Number(pass.index || 0) + 1);
const passTotal = Math.max(1, Number(pass.total || 1));
const recentOnly = vars.groupSearchRecentOnly === true;
const rawYear = String(vars.groupSearchPostYear || 'all').trim();
const targetYear = /^\d{4}$/.test(rawYear) ? rawYear : 'all';

vars.findDataCurrentSearchKeyword = keyword;
const searchUrl = groupUrl + '/search/?q=' + encodeURIComponent(keyword);

helpers.log('🔍 Tìm trong group từ khóa [' + passIndex + '/' + passTotal + ']: "' + keyword + '"');
await page.navigate(searchUrl);
await helpers.sleep(4000, signal);
if (vars.findDataResults && !vars.findDataResults.groupName) vars.findDataResults.groupName = await readGroupNameFromPage();

const filterResult = await page.evaluate(`
  const wantRecent = __args[0] === true;
  const wantYear = String(__args[1] || 'all');

  function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  function isVisible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function clickSynthetic(el) {
    if (!el) return false;
    try { el.scrollIntoView({ block: 'center', inline: 'center' }); } catch {}
    const init = { bubbles: true, cancelable: true, view: window };
    try { el.dispatchEvent(new PointerEvent('pointerdown', Object.assign({}, init, { pointerId: 1, pointerType: 'mouse' }))); } catch {}
    try { el.dispatchEvent(new MouseEvent('mousedown', init)); } catch {}
    try { el.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, init, { pointerId: 1, pointerType: 'mouse' }))); } catch {}
    try { el.dispatchEvent(new MouseEvent('mouseup', init)); } catch {}
    try { el.click(); return true; } catch {}
    return false;
  }

  function norm(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\\u0300-\\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase()
      .replace(/\\s+/g, ' ')
      .trim();
  }

  function filterNav() {
    const navs = Array.from(document.querySelectorAll('[role="navigation"]'));
    return navs.find(nav => {
      const label = norm(nav.getAttribute('aria-label'));
      return label.includes('bo loc ket qua') || label.includes('filter results') || label.includes('search filters');
    }) || document;
  }

  async function waitForControls(timeoutMs) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const root = filterNav();
      if (root.querySelector('[role="switch"], [role="combobox"], [role="feed"]')) return root;
      await delay(300);
    }
    return filterNav();
  }

  function findSwitchByKeywords(root, matchers) {
    const switches = Array.from(root.querySelectorAll('[role="switch"]')).filter(isVisible);
    return switches.find(el => {
      const label = norm((el.getAttribute('aria-label') || '') + ' ' + (el.innerText || el.textContent || ''));
      return matchers.some(m => label.includes(m));
    }) || null;
  }

  function findComboboxByKeywords(root, matchers) {
    const boxes = Array.from(root.querySelectorAll('[role="combobox"], [role="button"]')).filter(isVisible);
    return boxes.find(el => {
      const label = norm((el.getAttribute('aria-label') || '') + ' ' + (el.innerText || el.textContent || ''));
      return matchers.some(m => label.includes(m));
    }) || null;
  }

  const root = await waitForControls(6000);
  const state = {
    isBuySellOnly: false,
    viewPostsEnabled: false,
    recentApplied: false,
    yearApplied: false,
    yearRequested: wantYear
  };

  // Group Mua và bán thuần (VD: chỉ có tab Mua và bán) chỉ hiện 1 công tắc "Xem bài viết".
  const viewPostsSwitch = findSwitchByKeywords(root, ['xem bai viet', 'view posts']);
  if (viewPostsSwitch) {
    state.isBuySellOnly = true;
    if (viewPostsSwitch.getAttribute('aria-checked') !== 'true') {
      clickSynthetic(viewPostsSwitch);
      await delay(3500);
    }
    state.viewPostsEnabled = viewPostsSwitch.getAttribute('aria-checked') === 'true';
    return state;
  }

  if (wantRecent) {
    const recentSwitch = findSwitchByKeywords(root, ['moi day nhat', 'most recent', 'recent posts']);
    if (recentSwitch) {
      if (recentSwitch.getAttribute('aria-checked') !== 'true') {
        clickSynthetic(recentSwitch);
        await delay(2800);
      }
      state.recentApplied = true;
    }
  }

  if (wantYear !== 'all') {
    const dateBox = findComboboxByKeywords(filterNav(), ['ngay dang', 'date posted']);
    if (dateBox) {
      clickSynthetic(dateBox);
      await delay(1200);
      const options = Array.from(document.querySelectorAll('[role="listbox"] [role="option"], [role="menu"] [role="menuitem"], [role="menu"] [role="menuitemradio"]')).filter(isVisible);
      const match = options.find(el => norm(el.innerText || el.textContent) === norm(wantYear));
      if (match) {
        clickSynthetic(match);
        await delay(2800);
        state.yearApplied = true;
      } else {
        try { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); } catch {}
        await delay(400);
      }
    }
  }

  return state;
`, recentOnly, targetYear);

const appliedNotes = [];
if (filterResult && filterResult.isBuySellOnly) {
  appliedNotes.push('Nhóm mua bán: tự bật Xem bài viết');
} else {
  if (recentOnly) appliedNotes.push(filterResult && filterResult.recentApplied ? 'Mới đây nhất' : 'Không thấy nút Mới đây nhất');
  if (targetYear !== 'all') appliedNotes.push(filterResult && filterResult.yearApplied ? 'Năm ' + targetYear : 'Không chọn được năm ' + targetYear);
}

await helpers.logRunEvent({
  eventType: 'group_keyword_search',
  eventName: 'Tìm từ khóa trong group',
  targetType: 'group',
  status: 'success',
  isUserVisible: true,
  itemIndex: passIndex,
  targetUrl: searchUrl,
  message: 'Tìm trong group từ khóa [' + passIndex + '/' + passTotal + '] "' + keyword + '"' + (appliedNotes.length ? ' (' + appliedNotes.join(' • ') + ')' : ''),
  debugData: { keyword, passIndex, passTotal, recentOnly, targetYear, filterResult }
});

return {
  mode: 'group_search',
  keyword,
  passIndex,
  passTotal,
  searchUrl,
  filterResult
};$v757_block$, updated_at = now()
 WHERE name = '[engine] fb_open_group_keyword_search' AND kind = 'js' AND md5(code) = 'ec91406f58b1d6d2a03fde00d8b20ac0';

DO $post$
BEGIN
  IF (SELECT count(*) FROM public.auto_blocks WHERE id = 2860 AND name = '[engine] fb_open_group_discussion' AND md5(code) = '4d02a1ae1651009dd82dad278cc17aca') <> 1 THEN
    RAISE EXCEPTION 'V757 postflight: block "[engine] fb_open_group_discussion" không phải bản mới (md5 4d02a1ae1651009dd82dad278cc17aca)';
  END IF;
  IF (SELECT count(*) FROM public.auto_blocks WHERE id = 2863 AND name = '[engine] fb_extract_data_from_group_posts' AND md5(code) = 'a62b56bc74ae4a2cdfb1b3d677601473') <> 1 THEN
    RAISE EXCEPTION 'V757 postflight: block "[engine] fb_extract_data_from_group_posts" không phải bản mới (md5 a62b56bc74ae4a2cdfb1b3d677601473)';
  END IF;
  IF (SELECT count(*) FROM public.auto_blocks WHERE id = 2864 AND name = '[engine] fb_collect_group_comments' AND md5(code) = '25e1987e5db1f579de6464713c8c32b4') <> 1 THEN
    RAISE EXCEPTION 'V757 postflight: block "[engine] fb_collect_group_comments" không phải bản mới (md5 25e1987e5db1f579de6464713c8c32b4)';
  END IF;
  IF (SELECT count(*) FROM public.auto_blocks WHERE id = 2866 AND name = '[engine] fb_find_group_data_summary' AND md5(code) = '70f739c8a1dc40133628980a3a2763d1') <> 1 THEN
    RAISE EXCEPTION 'V757 postflight: block "[engine] fb_find_group_data_summary" không phải bản mới (md5 70f739c8a1dc40133628980a3a2763d1)';
  END IF;
  IF (SELECT count(*) FROM public.auto_blocks WHERE name = '[engine] fb_open_group_keyword_search' AND kind = 'js' AND md5(code) = 'c79c054d8a5930523d3bc0d1a3789aa9') <> 1 THEN
    RAISE EXCEPTION 'V757 postflight: block "[engine] fb_open_group_keyword_search" không phải bản mới (md5 c79c054d8a5930523d3bc0d1a3789aa9)';
  END IF;
END $post$;

COMMIT;
