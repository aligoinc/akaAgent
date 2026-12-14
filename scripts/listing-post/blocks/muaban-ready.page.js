// Trang đăng tin của Mua Bán đã sẵn sàng chưa. Có tin đang nhập dở thì bấm "Đăng tin mới" (bỏ bản nháp trên máy, không đụng tin đã đăng).
// Tài khoản thiếu SĐT / họ tên thì trang hiện "Cập nhật thông tin". Không __args.
// Trả { ready } | { loginRequired } | { contactMissing } | { pending, challenge? }.
if (isChallenge()) return { pending: true, challenge: true, title: document.title };
if (/dang-nhap|login/i.test(location.pathname) || hasLoginForm()) return { loginRequired: true };
if (!localStorage.getItem('token')) return { loginRequired: true };
const bodyText = norm(document.body ? document.body.innerText : '');
if (/Cập nhật thông tin/.test(bodyText) && /bổ sung các thông tin/.test(bodyText)) return { contactMissing: true };
const restart = mbButton('Đăng tin mới');
if (restart && /khôi phục/i.test(bodyText)) { pointerClick(restart); return { pending: true, restarted: true }; }
const form = mbForm();
const next = mbButton('Tiếp tục');
const label = form && Array.from(form.querySelectorAll('label')).find(el => /chuyên mục/i.test(el.textContent));
if (!form || !next || !label) return { pending: true, url: location.href.slice(0, 200) };
return { ready: true };
