// Sau khi bấm "Đồng ý đăng tin": trang gửi form rồi chuyển sang Quản lý tin (/tai-khoan/tin-dang.html, hộp "Thao tác đã được ghi nhận."),
// hoặc báo ô sai ngay trên form. __args[0] = tiêu đề tin vừa gửi (để chọn đúng hàng trong Quản lý tin).
// Trả { posted, listingId, link, siteStatus } | { notClicked, errors } (chưa gửi) | { siteError } | { needsTopUp } | { pending, submitted }.
// Trang thật đọc khi đăng thử 09/12/2026: hàng tin <tr> có td.listing-status-column ("Chờ duyệt"), a[href*="listing_id=<mã>"].
const wantTitle = fold(__args[0] || '');
if (isChallenge()) return { pending: true, challenge: true };
if (typeof window.__akaClickAt === 'number') {
  // Vẫn là trang form vừa bấm.
  if (window.__akaSubmitted || window.CAFELAND_REALPOST_SUBMITTING) return { pending: true, submitted: true };
  if (Date.now() - window.__akaClickAt < 3000) return { pending: true, submitted: false };
  const errors = cfErrors();
  if (errors.length) return { notClicked: true, errors };
  return { pending: true, submitted: false };
}
const text = norm(document.body ? document.body.innerText : '');
const url = location.href;
if (/\/tai-khoan\/tin-dang/i.test(location.pathname)) {
  // Quản lý tin: chọn hàng có tiêu đề trùng tin vừa gửi (danh sách mới nhất trước); không so được tiêu đề thì lấy hàng đầu.
  const rows = Array.from(document.querySelectorAll('tr')).filter(tr => tr.querySelector('a[href*="listing_id="]'));
  if (!rows.length) return document.readyState === 'complete' ? { pending: true, submitted: true, manage: true, url: url.slice(0, 300) } : { pending: true, submitted: true };
  const titleOf = tr => fold(tr.innerText);
  const row = (wantTitle && rows.slice(0, 10).find(tr => titleOf(tr).includes(wantTitle.slice(0, 60)))) || (!wantTitle ? rows[0] : null);
  if (!row) return { pending: true, submitted: true, manage: true, noRow: true, url: url.slice(0, 300) };
  const idLink = row.querySelector('a[href*="listing_id="]');
  const id = (idLink.getAttribute('href').match(/listing_id=(\d{4,})/) || [])[1] || '';
  const view = Array.from(row.querySelectorAll('a[href*="nhadat.cafeland.vn"]')).find(a => /\d{5,}/.test(a.href));
  const status = row.querySelector('td.listing-status-column');
  return { posted: true, listingId: id, link: view ? view.href.slice(0, 300) : '', siteStatus: status ? norm(status.innerText).slice(0, 60) : '', url: url.slice(0, 300) };
}
const idFrom = s => { const m = String(s).match(/(?:listing_id|post_id|id)=(\d{4,})/i) || String(s).match(/-(\d{6,})\.html/i) || String(s).match(/Mã tin\s*:?\s*(\d{4,})/i); return m ? m[1] : ''; };
const flashEls = Array.from(document.querySelectorAll('.alert, .toast-body, [role="alert"]')).filter(visible);
const flash = flashEls.map(el => norm(el.innerText)).filter(Boolean);
// Báo lỗi xét trước (câu lỗi có thể chứa chữ "đã đăng": "trùng với tin bạn đã đăng").
const badEl = flashEls.find(el => /alert-(danger|error|warning)|is-error/.test(el.className || ''));
const bad = (badEl && norm(badEl.innerText)) || flash.find(t => /lỗi|không thể|thất bại|không hợp lệ|bắt buộc/i.test(t));
const ok = bad ? '' : flash.find(t => /thành công|chờ (kiểm )?duyệt|đã (được )?gửi|đã đăng/i.test(t));
if (ok || (!bad && /thanh-cong|success/i.test(url))) {
  const linkEl = Array.from(document.querySelectorAll('a[href*="nhadat.cafeland.vn"]')).find(el => visible(el) && /\d{5,}/.test(el.href));
  return { posted: true, listingId: idFrom(url) || idFrom(ok || '') || (linkEl ? idFrom(linkEl.href) : ''), link: linkEl ? linkEl.href.slice(0, 300) : '',
    url: url.slice(0, 300), message: (ok || '').slice(0, 200) };
}
if (/số dư (ví )?không đủ|không đủ số dư|vui lòng nạp/i.test(text)) return { needsTopUp: true, url: url.slice(0, 300) };
if (bad) return { siteError: bad.slice(0, 300) };
if (cfId('propertyForm')) {
  const errors = cfErrors();
  if (errors.length) return { siteError: errors.slice(0, 3).join('; ').slice(0, 300) };
}
return { pending: true, submitted: true, url: url.slice(0, 300) };
