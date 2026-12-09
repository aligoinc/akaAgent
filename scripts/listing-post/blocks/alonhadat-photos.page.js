// Đánh dấu ô chọn ảnh. Không __args. Trả { selector, count } | { layoutChanged, field }.
const input = document.querySelector('.post-content input.inputimage') || document.querySelector('input[type="file"][name="img"]');
if (!input) return { layoutChanged: true, field: 'photos' };
guardFileEvents(input);
return { selector: mark(input, 'photos'), count: input.files ? input.files.length : 0 };
