// Trang đăng tin đã sẵn sàng chưa. __args[0] = true khi đăng tin cho thuê (trang /dang-tin/cho-thue).
// Trả { ready, contactMissing? } | { loginRequired } | { pending, challenge? }.
if (isChallenge()) return { pending: true, challenge: true, title: document.title };
if (/dang-nhap|login|\/auth\//i.test(location.pathname) || (!cfId('propertyForm') && hasLoginForm())) return { loginRequired: true };
const form = cfId('propertyForm');
if (!form || !cfId('nextStepBtn') || !document.querySelector('input[name="listingCategory"]') || cfActive() < 0) return { pending: true, url: location.href.slice(0, 200) };
const name = cfId('contactName'), phone = cfId('contactMobile');
if (!name || !phone || !norm(name.value) || !norm(phone.value)) return { ready: true, contactMissing: true };
return { ready: true };
