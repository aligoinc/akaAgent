// Chờ trang nhận đủ ảnh (danh sách xem trước + ô tệp). __args[0] = số ảnh. Trang chặn tổng dung lượng > 29 MB lúc bấm Đăng tin.
// Trả { count, sizeMb } | { errors } | { pending }.
const want = Number(__args[0]) || 0;
const input = document.querySelector('[data-aka-post="photos"]');
const shown = document.querySelectorAll('.lst-upload-image .item').length;
const files = input && input.files ? input.files.length : 0;
const sizeMb = typeof GetImageSize === 'function' ? GetImageSize() : 0;
if (sizeMb > 29) return { errors: ['Tổng dung lượng ảnh ' + Math.round(sizeMb) + ' MB, Alonhadat nhận tối đa 29 MB'], count: files };
if (files >= want && shown >= want) return { count: files, sizeMb: Math.round(sizeMb * 10) / 10 };
return { pending: true, count: files, shown };
