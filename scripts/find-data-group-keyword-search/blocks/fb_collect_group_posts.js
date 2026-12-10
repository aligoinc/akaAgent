
const needsFeed = vars.isFindInPost === true || vars.isFindInComment === true || vars.isFindPostLink === true || vars.isFindNewInteractors === true;
if (!needsFeed) {
  vars.findDataPosts = [];
  return { posts: [], skippedFeed: true };
}

const limit = Math.max(1, Number(vars.countPostFindData || input.countPostFindData || 10));
const collectPostDetails = vars.isFindInPost === true || vars.isFindPostLink === true;
const useUidOnlyPostScan = vars.isFindNewInteractors === true && collectPostDetails !== true;

const selectors = {
  posts: await helpers.element('fb_post_in_uid'),
  seeMore: await helpers.element('fb_see_more_content_post_btn'),
  uidInPost: await helpers.element('fb_uid_in_post_in_uid'),
  content: await helpers.element('fb_content_in_post_in_uid'),
  rawPostLink: await helpers.element('RawPostLinkInUid'),
  postLink: await helpers.element('PostLinkInUid')
};
const collectPostLinks = true;
const isGroupSearchPass = Boolean(vars.loopItem && typeof vars.loopItem === 'object' && vars.loopItem.mode === 'group_search');
const currentSearchKeyword = isGroupSearchPass
  ? String(vars.loopItem.keyword || vars.findDataCurrentSearchKeyword || '').trim()
  : '';
const seenPostKeysObj = (vars.findDataGroupSearchState && vars.findDataGroupSearchState.seenPostKeys) || {};
const knownPostKeys = isGroupSearchPass ? Object.keys(seenPostKeysObj) : [];
// Bài đã đọc ở các lượt trước (bộ lập lịch đọc từ DB, 30 ngày, theo chiến dịch + group + điều kiện tìm).
const historyPostKeys = isGroupSearchPass && Array.isArray(vars.findDataSeenPostKeys)
  ? vars.findDataSeenPostKeys.map(key => String(key || '')).filter(Boolean).slice(0, 5000)
  : [];
// Chỉ dừng cuộn sớm khi bật "Mới đây nhất" (kết quả xếp theo thời gian thì gặp bài cũ liên tiếp là đã tới mốc lần trước).
const stopAfterSeen = isGroupSearchPass && vars.groupSearchRecentOnly === true ? 10 : 0;

const posts = await page.evaluate(`
  const selectors = __args[0];
  const limit = __args[1];
  const collectPostLinks = __args[2] === true;
  const isGroupSearchPass = __args[3] === true;
  const knownPostKeys = new Set(Array.isArray(__args[4]) ? __args[4] : []);
  const historyPostKeys = new Set(Array.isArray(__args[5]) ? __args[5] : []);
  const stopAfterSeen = Number(__args[6]) || 0;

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
    const context = root || document;
    try {
      const result = document.evaluate(xpath, context, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
      for (let i = 0; i < result.snapshotLength; i++) out.push(result.snapshotItem(i));
    } catch {}
    const filtered = out.filter(Boolean);
    if (root && root !== document && root.nodeType === 1) {
      return filtered.filter(el => el === root || (root.contains && root.contains(el)));
    }
    return filtered;
  }

  function clickSynthetic(el) {
    if (!el) return;
    try { el.scrollIntoView({ block: 'center', inline: 'center' }); } catch {}
    const init = { bubbles: true, cancelable: true, view: window };
    try { el.dispatchEvent(new PointerEvent('pointerdown', Object.assign({}, init, { pointerId: 1, pointerType: 'mouse' }))); } catch {}
    try { el.dispatchEvent(new MouseEvent('mousedown', init)); } catch {}
    try { el.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, init, { pointerId: 1, pointerType: 'mouse' }))); } catch {}
    try { el.dispatchEvent(new MouseEvent('mouseup', init)); } catch {}
    try { el.click(); } catch {}
  }

  function simulateFocusin(element) {
    if (!element) return;
    try {
      let event = new FocusEvent("focusin", {
        view: window,
        bubbles: true,
        cancelable: true,
      });

      element.dispatchEvent(event);
    } catch {
      try { element.dispatchEvent(new Event('focusin', { bubbles: true, cancelable: true })); } catch {}
    }
  }

  function hrefOf(el) {
    return el ? (el.href || el.getAttribute('href') || '') : '';
  }

  function cleanPostHref(href) {
    if (!href) return '';
    try {
      const url = new URL(href, location.href);
      if (/^(m|mbasic|mobile)\.facebook\.com$/i.test(url.hostname)) {
        url.hostname = 'www.facebook.com';
      }
      url.hash = '';
      Array.from(url.searchParams.keys()).forEach(key => {
        if (
          key.startsWith('__') ||
          key === 'mibextid' ||
          key === 'ref' ||
          key === 'locale' ||
          key === 'comment_id' ||
          key === 'reply_comment_id'
        ) {
          url.searchParams.delete(key);
        }
      });
      return url.href;
    } catch {
      return String(href || '').trim();
    }
  }

  function normalizeHref(href) {
    return cleanPostHref(href);
  }

  function isCommentPermalink(href) {
    if (!href) return false;
    try {
      const url = new URL(href, location.href);
      if (url.searchParams.has('comment_id') || url.searchParams.has('reply_comment_id')) return true;
      const rawQuery = String(url.search || '').toLowerCase();
      return rawQuery.includes('comment_id=') || rawQuery.includes('reply_comment_id=');
    } catch {
      const raw = String(href || '').toLowerCase();
      return raw.includes('comment_id=') || raw.includes('reply_comment_id=');
    }
  }

  function isPostPermalink(href) {
    if (!href || isCommentPermalink(href)) return false;
    return href.includes('/posts/') || href.includes('story_fbid=');
  }

  function firstPostLink(post) {
    const links = xpathAll(selectors.postLink, post)
      .map(el => normalizeHref(hrefOf(el)))
      .filter(Boolean)
      .filter(isPostPermalink);
    return links[0] || '';
  }

  async function resolvePostLink(post) {
    let rawPostLink = '';
    let postLink = firstPostLink(post);
    if (postLink) return { rawPostLink, postLink };

    const rawLinks = xpathAll(selectors.rawPostLink, post)
      .filter(el => !isCommentPermalink(normalizeHref(hrefOf(el))))
      .slice(0, 5);
    for (const rawLinkEl of rawLinks) {
      rawPostLink = rawPostLink || cleanPostHref(hrefOf(rawLinkEl));
      try { rawLinkEl.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch {}
      simulateFocusin(rawLinkEl);
      await delay(500);
      postLink = firstPostLink(post);
      if (postLink) break;
    }

    return { rawPostLink, postLink };
  }

  function extractUid(href) {
    if (!href) return '';
    try {
      const url = new URL(href, location.href);
      const id = url.searchParams.get('id');
      if (id) return id;
      const parts = url.pathname.split('/').filter(Boolean);
      const lowerParts = parts.map(p => p.toLowerCase());
      const userIndex = lowerParts.indexOf('user');
      if (userIndex >= 0 && parts[userIndex + 1]) return parts[userIndex + 1];
      const mpIndex = lowerParts.indexOf('marketplace');
      if (mpIndex >= 0 && lowerParts[mpIndex + 1] === 'profile' && parts[mpIndex + 2]) return parts[mpIndex + 2];
      return parts[parts.length - 1] || '';
    } catch {
      return String(href || '').trim();
    }
  }

  function isRealSearchPost(el) {
    if (!isGroupSearchPass) return true;
    if (!el || el.nodeType !== 1) return false;
    // Bỏ qua loading skeleton hoặc thẻ gợi ý thành viên (role="article" không phải bài viết).
    if (el.getAttribute('role') === 'article' && !el.querySelector('[data-focus="feed_story"]')) return false;
    if (el.querySelector('[role="status"][aria-label*="Đang tải"], [role="status"][aria-label*="Loading"]')) {
      if (!el.querySelector('[data-focus="feed_story"], h2, h3, h4')) return false;
    }
    if (el.querySelector('[data-focus="feed_story"]')) return true;
    if (xpathAll(selectors.uidInPost, el).length > 0) return true;
    if (el.querySelector('[role="button"][aria-label*="Bình luận"], [role="button"][aria-label*="Comment"]')) return true;
    return false;
  }

  function readCandidatePosts() {
    const all = xpathAll(selectors.posts);
    return isGroupSearchPass ? all.filter(isRealSearchPost) : all;
  }

  function buildPostDedupKey(postLink, rawPostLink, authorUid, content) {
    const link = String(postLink || '').trim().replace(/\\/+$/g, '').toLowerCase();
    if (link) return 'link:' + link;
    const raw = String(rawPostLink || '').trim().replace(/\\/+$/g, '').toLowerCase();
    if (raw && !raw.includes('/search/?') && !raw.includes('/search?')) return 'raw:' + raw;
    const snippet = String(content || '').replace(/\\s+/g, ' ').trim().toLowerCase().slice(0, 140);
    if (!snippet) return '';
    return 'text:' + String(authorUid || '').trim().toLowerCase() + '|' + snippet;
  }

  // Đánh dấu bài đã lấy để bước tải comment tìm lại đúng bài (không dựa vào thứ tự trên trang).
  if (isGroupSearchPass) {
    document.querySelectorAll('[data-aka-gs-post]').forEach(el => el.removeAttribute('data-aka-gs-post'));
  }

  const rows = [];
  let skippedDuplicates = 0;
  let skippedSeen = 0;
  let consecutiveSeen = 0;
  let stoppedBySeen = false;

  async function inspectPost(post, i) {
    try {
      const seeMoreButtons = xpathAll(selectors.seeMore, post).filter(isVisible).slice(0, 5);
      for (const btn of seeMoreButtons) {
        clickSynthetic(btn);
        await delay(300);
      }
    } catch {}

    const contentParts = xpathAll(selectors.content, post)
      .map(el => (el.innerText || el.textContent || '').trim())
      .filter(Boolean);
    const content = Array.from(new Set(contentParts)).join('\\n').trim() || (post.innerText || post.textContent || '').trim();
    const authorLink = xpathAll(selectors.uidInPost, post)[0];
    const authorUrl = authorLink ? (authorLink.href || authorLink.getAttribute('href') || '') : '';
    const authorName = authorLink ? (authorLink.innerText || authorLink.textContent || '').trim() : '';
    const authorUid = extractUid(authorUrl);
    const linkInfo = collectPostLinks ? await resolvePostLink(post) : { rawPostLink: '', postLink: '' };
    const dedupKey = isGroupSearchPass
      ? buildPostDedupKey(linkInfo.postLink, linkInfo.rawPostLink, authorUid, content)
      : '';
    if (isGroupSearchPass && dedupKey && knownPostKeys.has(dedupKey)) {
      skippedDuplicates++;
      return;
    }
    if (isGroupSearchPass && dedupKey && historyPostKeys.has(dedupKey)) {
      skippedSeen++;
      consecutiveSeen++;
      if (stopAfterSeen > 0 && consecutiveSeen >= stopAfterSeen) stoppedBySeen = true;
      return;
    }
    consecutiveSeen = 0;
    if (isGroupSearchPass && dedupKey) knownPostKeys.add(dedupKey);
    if (isGroupSearchPass) {
      try { post.setAttribute('data-aka-gs-post', String(rows.length + 1)); } catch {}
    }
    rows.push({
      index: rows.length + 1,
      domIndex: i,
      dedupKey,
      content,
      authorUrl,
      authorName,
      authorUid,
      rawPostLink: linkInfo.rawPostLink || '',
      postLink: linkInfo.postLink || ''
    });
  }

  const startedAt = Date.now();
  let stableCount = 0;
  let postElements = readCandidatePosts();
  if (!isGroupSearchPass) {
    // Lướt feed thường: giữ nguyên cách cũ (cuộn đủ số bài rồi mới đọc).
    while (postElements.length < limit && Date.now() - startedAt < 5 * 60 * 1000 && stableCount < 2) {
      const oldCount = postElements.length;
      if (postElements.length > 0) {
        postElements[postElements.length - 1].scrollIntoView(true);
      }
      await delay(2500);
      postElements = readCandidatePosts();
      stableCount = postElements.length <= oldCount ? stableCount + 1 : 0;
    }
    const maxInspect = Math.min(postElements.length, limit);
    for (let i = 0; i < maxInspect && rows.length < limit; i++) {
      await inspectPost(postElements[i], i);
    }
  } else {
    // Tìm từ khóa: đọc dần từng đợt bài vừa tải, bỏ bài đã lấy, dừng cuộn khi đủ bài mới hoặc gặp nhiều bài cũ liên tiếp.
    let inspected = 0;
    // Giới hạn số bài đọc như trước (tối đa gấp 3 số bài cần lấy), thêm gấp 2 khi có bài đã lấy ở lần trước để vượt qua chúng.
    const maxInspect = limit * 3 + (historyPostKeys.size > 0 ? limit * 2 : 0);
    while (true) {
      while (inspected < postElements.length && inspected < maxInspect && rows.length < limit && !stoppedBySeen) {
        await inspectPost(postElements[inspected], inspected);
        inspected++;
      }
      if (rows.length >= limit || stoppedBySeen || inspected >= maxInspect) break;
      if (Date.now() - startedAt >= 5 * 60 * 1000 || stableCount >= 2) break;
      const oldCount = postElements.length;
      if (postElements.length > 0) {
        postElements[postElements.length - 1].scrollIntoView(true);
      }
      await delay(2500);
      postElements = readCandidatePosts();
      stableCount = postElements.length <= oldCount ? stableCount + 1 : 0;
    }
  }

  return { rows, skippedDuplicates, skippedSeen, stoppedBySeen };
`, selectors, limit, collectPostLinks, isGroupSearchPass, knownPostKeys, historyPostKeys, stopAfterSeen);

const collectedRows = Array.isArray(posts)
  ? posts
  : (posts && Array.isArray(posts.rows) ? posts.rows : []);
const skippedDuplicates = posts && typeof posts.skippedDuplicates === 'number' ? posts.skippedDuplicates : 0;
const skippedSeen = posts && typeof posts.skippedSeen === 'number' ? posts.skippedSeen : 0;
const stoppedBySeen = Boolean(posts && posts.stoppedBySeen);
if (isGroupSearchPass) {
  if (!vars.findDataGroupSearchState || typeof vars.findDataGroupSearchState !== 'object') {
    vars.findDataGroupSearchState = { seenPostKeys: {} };
  }
  if (!vars.findDataGroupSearchState.seenPostKeys || typeof vars.findDataGroupSearchState.seenPostKeys !== 'object') {
    vars.findDataGroupSearchState.seenPostKeys = {};
  }
  for (const row of collectedRows) {
    row.searchKeyword = currentSearchKeyword;
    if (row.dedupKey) vars.findDataGroupSearchState.seenPostKeys[row.dedupKey] = true;
  }
}

vars.findDataPosts = collectedRows;
helpers.log(
  isGroupSearchPass
    ? ('Từ khóa "' + currentSearchKeyword + '": đã tải ' + vars.findDataPosts.length + ' bài viết mới'
      + (skippedDuplicates > 0 ? ' (bỏ qua ' + skippedDuplicates + ' bài trùng)' : '')
      + (skippedSeen > 0 ? ' (bỏ qua ' + skippedSeen + ' bài đã lấy ở lần trước' + (stoppedBySeen ? ', dừng cuộn' : '') + ')' : ''))
    : ('Đã tải ' + vars.findDataPosts.length + ' bài viết trong group')
);
await helpers.logRunEvent({
  eventType: 'scroll_feed',
  eventName: 'Cuộn feed',
  targetType: 'feed',
  status: 'success',
  isUserVisible: false,
  xpath: selectors.posts,
  message: 'Đã cuộn feed để tải bài viết',
  debugData: { limit, collectPostLinks, useUidOnlyPostScan }
});
await helpers.logRunEvent({
  eventType: 'collect_posts',
  eventName: 'Lấy danh sách bài post',
  targetType: 'post',
  status: 'success',
  isUserVisible: true,
  xpath: selectors.posts,
  elementCount: vars.findDataPosts.length,
  message: 'Lấy được ' + vars.findDataPosts.length + ' bài viết trong group',
  debugData: { limit, collectPostLinks, skippedDuplicates, skippedSeen, stoppedBySeen }
});
return { posts: vars.findDataPosts };
