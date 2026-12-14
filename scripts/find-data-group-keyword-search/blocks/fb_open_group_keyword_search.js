const pass = vars.loopItem && typeof vars.loopItem === 'object' ? vars.loopItem : null;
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
};