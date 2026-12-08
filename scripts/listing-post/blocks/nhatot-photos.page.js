// Đánh dấu ô chọn ảnh / video của tin (không phải ô ảnh giấy tờ pháp lý). Không __args. Trả { selector, count }.
const inputs = Array.from(document.querySelectorAll('input[type="file"]'));
const input = inputs.find(el => /video/.test(el.accept || '') && /image/.test(el.accept || '')) || inputs[0];
if (!input) return { layoutChanged: true, field: 'photos' };
let box = input;
for (let i = 0; i < 6 && box.parentElement; i++) box = box.parentElement;
const count = Array.from(box.querySelectorAll('img')).filter(img => /cdn\.chotot\.com\/raw|^blob:/.test(img.src)).length;
return { selector: mark(input, 'photos'), count };
