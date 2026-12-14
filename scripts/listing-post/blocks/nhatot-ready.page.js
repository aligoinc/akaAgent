// Trang đăng tin Nhà Tốt đã sẵn sàng chưa. Không __args. Trả pending | challenge | loginRequired | ready | layoutChanged.
if (isChallenge()) return { pending: true, challenge: true, title: norm(document.title).slice(0, 120) };
if (document.readyState === 'loading' || !document.body) return { pending: true };
if (/id\.chotot\.com|\/login|dang-nhap/i.test(location.href) || hasLoginForm()) return { loginRequired: true, url: location.href.slice(0, 200) };
if (chip('Nhà ở') && chip('Bán')) return { ready: true, url: location.href.slice(0, 200) };
if (!/\/dang-tin/.test(location.pathname)) return { pending: true, wrongPage: true, url: location.href.slice(0, 200) };
return { pending: true, layoutChanged: true, title: norm(document.title).slice(0, 120) };
