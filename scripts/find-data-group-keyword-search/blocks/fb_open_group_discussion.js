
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
