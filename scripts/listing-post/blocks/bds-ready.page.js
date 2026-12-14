// Trang "Tạo tin đăng" của batdongsan đã sẵn sàng chưa. Không __args. Trả pending (block gọi lại) | challenge | loginRequired | ready | layoutChanged.
if (isChallenge()) return { pending: true, challenge: true, title: norm(document.title).slice(0, 120) };
if (document.readyState === 'loading' || !document.body) return { pending: true };
if (/dang-nhap|login|sign-?in/i.test(location.pathname) || hasLoginForm()) return { loginRequired: true, url: location.href.slice(0, 200) };
const need = Array.from(document.querySelectorAll('button[data-tracking-id="click-choose-need"]')).filter(visible);
if (need.length >= 2) return { ready: true, url: location.href.slice(0, 200) };
if (!/\/nguoi-ban\/dang-tin/.test(location.pathname)) return { pending: true, wrongPage: true, url: location.href.slice(0, 200) };
return { pending: true, layoutChanged: true, title: norm(document.title).slice(0, 120) };
