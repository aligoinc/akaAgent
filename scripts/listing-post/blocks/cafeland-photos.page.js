// Bước 5: đánh dấu ô chọn ảnh bất động sản. Không __args. Trả { selector, count } | { layoutChanged, field }.
const input = cfId('imageInput');
if (!input) return { layoutChanged: true, field: 'photos' };
guardFileEvents(input);
return { selector: mark(input, 'photos'), count: document.querySelectorAll('#previewGrid .cl-preview-item').length };
