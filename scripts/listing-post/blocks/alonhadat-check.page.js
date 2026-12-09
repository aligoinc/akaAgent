// Kiểm trước khi gửi theo đúng luật trang kiểm lúc bấm Đăng tin (độ dài, SĐT, số nguyên), cộng chữ báo đỏ đang hiện. Không __args.
// Trả { errors }.
const v = id => { const el = aloField(id); return el ? String(el.value || '') : ''; };
const errors = aloRequireErrors();
const title = v('tieude'), body = v('noidung');
const hasPhone = typeof FindPhoneInString === 'function' ? FindPhoneInString : () => false;
const isInt = s => /^\d+$/.test(String(s).replace(/\s/g, ''));
if (title.length < 30 || title.length > 90) errors.push('Tiêu đề từ 30 - 90 ký tự (đang ' + title.length + ')');
if (hasPhone(title)) errors.push('Tiêu đề không được để số điện thoại');
if (body.length < 200 || body.length > 40000) errors.push('Nội dung từ 200 - 40000 ký tự (đang ' + body.length + ')');
if (hasPhone(body)) errors.push('Nội dung không được để số điện thoại');
if (!isInt(v('dientich'))) errors.push('Diện tích chỉ nhập số nguyên');
if (!isInt(v('gia')) || parseInt(v('gia'), 10) === 0) errors.push('Giá chỉ nhập số nguyên lớn hơn 0');
for (const [id, label] of [['solau', 'Số lầu'], ['sophongngu', 'Số phòng ngủ']]) if (v(id) && !isInt(v(id))) errors.push(label + ' chỉ nhập số nguyên');
const type = v('loaibds');
if (['1', '2', '3', '9', '10', '11', '12', '13'].includes(type) && !norm(v('duongrong'))) errors.push('Chưa nhập chiều rộng đường trước nhà');
if (['1', '2', '3', '4'].includes(type) && !norm(v('sophongngu'))) errors.push('Chưa nhập số phòng ngủ');
if (['1', '2', '3', '4'].includes(type) && !norm(v('solau'))) errors.push('Chưa nhập số lầu');
if (type === '4' && !v('project')) errors.push('Chưa chọn dự án');
for (const [id, label] of [['loaitin', 'loại tin'], ['loaibds', 'loại BĐS'], ['tinh', 'tỉnh'], ['huyen', 'huyện']]) if (!v(id) || v(id) === '0') errors.push('Chưa chọn ' + label);
if (!v('phuong')) errors.push('Chưa chọn phường/xã');
if (!v('duong')) errors.push('Chưa chọn đường/phố');
const agree = aloField('agree');
if (agree && !agree.checked) errors.push('Chưa đánh dấu cam kết thông tin đúng sự thật');
return { errors: Array.from(new Set(errors)).slice(0, 6) };
