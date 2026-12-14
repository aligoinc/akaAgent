// Hàm chạy TRONG TRANG, ghép đầu mỗi script page.evaluate của block TikTok (bộ sinh nối chuỗi, không sửa tay trong DB).
// __args[0] luôn là bộ chỗ tìm phần tử (tiktokSelectors của block). Bộ tìm nhận cả XPath lẫn CSS, như PageController của Desktop.
const SEL = (__args && __args[0]) || {};
function delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
function norm(value) { return value == null ? '' : String(value).replace(/\s+/g, ' ').trim(); }
function isXpath(selector) { return /^\s*(\/|\(|\.\/)/.test(String(selector || '')); }
function findAll(selector, context) {
  const root = context || document;
  if (!selector) return [];
  if (isXpath(selector)) {
    const out = [];
    const snap = document.evaluate(selector, root, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
    for (let i = 0; i < snap.snapshotLength; i++) out.push(snap.snapshotItem(i));
    return out;
  }
  return Array.from(root.querySelectorAll(selector));
}
function findOne(selector, context) { return findAll(selector, context)[0] || null; }
function visible(el) {
  if (!el) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}
function inViewport(el) {
  if (!visible(el)) return false;
  const rect = el.getBoundingClientRect();
  return rect.bottom > 0 && rect.top < (window.innerHeight || 800);
}
// Dữ liệu nhúng của trang (JSON __UNIVERSAL_DATA_FOR_REHYDRATION__ → __DEFAULT_SCOPE__). Trang đổi qua lại trong trang (SPA) thì dữ liệu nhúng
// là của lần tải đầu: block luôn mở trang bằng page.open nên dữ liệu đúng trang đang xem.
function scope() {
  const node = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');
  if (!node) return null;
  try { return JSON.parse(node.textContent || '{}').__DEFAULT_SCOPE__ || null; } catch (e) { return null; }
}
// Tài khoản đang đăng nhập (uniqueId) theo dữ liệu nhúng; '' = chưa đăng nhập, null = chưa đọc được.
function loggedInUser(data) {
  const ctx = data && data['webapp.app-context'];
  if (!ctx) return null;
  return ctx.user && ctx.user.uniqueId ? String(ctx.user.uniqueId) : '';
}
// Trang xác minh / captcha của TikTok.
function isChallenge() {
  if (findAll(SEL.tiktok_captcha).some(visible)) return true;
  return /captcha|verify to continue|xác minh để tiếp tục/i.test(document.title || '');
}
// Trang báo lỗi tải ("Something went wrong" / "Đã xảy ra lỗi", có nút thử lại): TikTok hay trả kiểu này khi nghi máy tự động.
function isErrorPage() {
  const main = document.querySelector('main') || document.body;
  const text = norm(main && main.innerText).slice(0, 4000);
  return /Something went wrong|Đã xảy ra lỗi|Có lỗi xảy ra/i.test(text) && !!Array.from(document.querySelectorAll('button')).find(b => /Thử lại|Refresh|Try again|Làm mới/i.test(norm(b.innerText)));
}
// "12,3K" / "1,2 Tr" / "980" → số (lượt xem trên lưới / thẻ tìm kiếm).
function parseCount(text) {
  const raw = norm(text).replace(/\s/g, '').toUpperCase();
  const match = raw.match(/^([\d.,]+)(K|M|B|N|TR|T|TỶ)?/);
  if (!match) return null;
  let num = match[1];
  if (match[2]) num = num.replace(',', '.');
  else num = num.replace(/[.,]/g, '');
  const value = Number(num);
  if (!Number.isFinite(value)) return null;
  const mult = { K: 1e3, N: 1e3, M: 1e6, TR: 1e6, B: 1e9, T: 1e9, 'TỶ': 1e9 }[match[2] || ''] || 1;
  return Math.round(value * mult);
}
// Link video / bài ảnh → { username, id, kind }.
function videoRef(href) {
  const match = String(href || '').match(/\/@([^/?#]+)\/(video|photo)\/(\d{8,25})/);
  return match ? { username: decodeURIComponent(match[1]).toLowerCase(), id: match[3], kind: match[2] } : null;
}
