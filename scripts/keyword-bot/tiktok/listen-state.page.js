(() => {
  // Trang tin nhắn TikTok của cửa sổ nghe: địa chỉ, uid của chính tài khoản (dữ liệu nhúng), captcha, danh sách đã dựng chưa. Chỉ đọc.
  const CAPTCHA = __CAPTCHA__;
  const visible = el => {
    if (!el || el.nodeType !== 1) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };
  let uid = '';
  try {
    const node = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');
    const user = JSON.parse(node.textContent).__DEFAULT_SCOPE__['webapp.app-context'].user;
    uid = user && user.uid ? String(user.uid) : '';
  } catch (e) { uid = ''; }
  let challenge = /captcha|verify to continue|xác minh để tiếp tục/i.test(document.title || '');
  try {
    const found = document.evaluate(CAPTCHA, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
    for (let i = 0; i < found.snapshotLength && !challenge; i += 1) challenge = visible(found.snapshotItem(i));
  } catch (e) { /* chỗ tìm hỏng: bỏ */ }
  for (const media of document.querySelectorAll('video, audio')) { media.muted = true; media.volume = 0; }
  return { href: location.href, uid, challenge, list: !!document.querySelector('[data-e2e="dm-new-conversation-list"]'), ready: document.readyState };
})()
