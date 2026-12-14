// Ghi mã khách gõ vào ô và hỏi trang mã có đúng không, bằng đúng lệnh trang dùng trước khi gửi (chưa gửi tin). __args[0] = mã.
// Trả { match } | { layoutChanged, field }.
const code = String(__args[0] || '').trim();
const input = aloField('captcha');
if (!input) return { layoutChanged: true, field: 'captcha' };
setNative(input, code);
const answer = await aloPost('/handler/Handler.ashx?command=11&captcha=' + encodeURIComponent(code));
return { match: answer === '1' };
