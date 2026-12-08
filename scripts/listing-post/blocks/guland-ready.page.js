// Trang đăng tin của Guland đã sẵn sàng chưa: form, jQuery, danh sách tỉnh. Không __args.
// Trả { ready, contactMissing? } | { loginRequired } | { pending, challenge? }.
if (isChallenge()) return { pending: true, challenge: true, title: document.title };
if (/dang-nhap|login/i.test(location.pathname) || (!glId('form-create-post') && hasLoginForm())) return { loginRequired: true };
const form = glId('form-create-post');
if (!form || !glId('btn-save') || !gl$() || !glId('province_id_create_post') || glOptions(glId('province_id_create_post')).length < 10) return { pending: true, url: location.href.slice(0, 200) };
// Đã đăng nhập thì đầu trang có link "tin đã đăng" của tài khoản.
if (!document.querySelector('a[href*="/tin-da-dang-"]')) return { loginRequired: true };
const phone = form.querySelector('input[name="user_create_phone"]'), name = form.querySelector('input[name="user_create_name"]');
if (!phone || !name || !norm(phone.value) || !norm(name.value)) return { ready: true, contactMissing: true };
return { ready: true };
