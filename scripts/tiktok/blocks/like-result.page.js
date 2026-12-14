// Kết quả bấm thả tim: phản hồi digg đã ghi + trạng thái nút.
const store = window.__akaTtDigg || null;
const icon = findAll(SEL.tiktok_like_icon).find(inViewport);
return { results: store ? store.results : null, challenge: isChallenge(), pressed: icon ? icon.getAttribute('aria-pressed') === 'true' : null };
