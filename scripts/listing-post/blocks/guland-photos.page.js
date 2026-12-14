// Ô chọn ảnh thực tế (ảnh tải lên ngay khi chọn). Không __args. Trả { selector, count } | { layoutChanged }.
const input = glId('file_real');
if (!input || !glId('image_reals')) return { layoutChanged: true, field: 'photos' };
guardFileEvents(input);
return { selector: mark(input, 'photos'), count: glId('image_reals').querySelectorAll('.h-rectangle').length };
