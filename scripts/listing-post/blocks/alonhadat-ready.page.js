// Trang đăng tin đã sẵn sàng chưa; kiểm đăng nhập + quyền đăng bằng đúng lệnh trang dùng lúc bấm Đăng tin (chỉ đọc). Không __args.
// Trả { ready, quota?, contactMissing? } | { loginRequired } | { pending, challenge? }.
if (isChallenge()) return { pending: true, challenge: true, title: document.title };
const title = aloField('tieude');
if (!aloField('form1') || !title || !aloField('loaibds') || !aloField('tinh')) return { pending: true, url: location.href.slice(0, 200) };
aloHooks();
if (await aloPost('/handler/Handler.ashx?command=10') !== '1') return { loginRequired: true };
if (await aloPost('/publish/handler/Handler.ashx?command=14&status=1') !== '1') return { ready: true, quota: true };
const name = aloField('lienhe'), phone = aloField('dienthoai');
if (!name || !phone || !norm(name.value) || !norm(phone.value)) return { ready: true, contactMissing: true };
return { ready: true };
