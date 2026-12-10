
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
