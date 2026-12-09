// Bước 2: đánh dấu ô chọn ảnh của tin (ô nhận .jpg, không phải ô video riêng). Không __args. Trả { selector, count } (ảnh đã có trên trang).
const inputs = Array.from(document.querySelectorAll('input[type="file"]'));
const input = inputs.find(el => /\.jpe?g/i.test(el.accept || '') && el.multiple) || inputs.find(el => /image|\.jpe?g/i.test(el.accept || ''));
if (!input) return { layoutChanged: true, field: 'photos' };
const pageCounter = (norm(document.body.innerText).match(/\((\d+)\s*\/\s*(\d+)\)/) || []);
guardFileEvents(input);
return { selector: mark(input, 'photos'), count: Number(pageCounter[1]) || 0, max: Number(pageCounter[2]) || null };
