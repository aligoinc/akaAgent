// Bước 1: chọn nhóm (Nhà bán / Đất bán) và loại BĐS theo mã "<nhóm>-<loại>" (= id nút listingType-<nhóm>-<loại>). __args[0] = values.
// Trả { ok } | { layoutChanged, field }.
const values = __args[0] || {};
const code = values.category && values.category.code ? String(values.category.code) : '';
const radio = code ? cfId('listingType-' + code) : null;
if (!radio) return { layoutChanged: true, field: 'category' };
const group = code.split('-')[0];
// Trang bán chia Nhà bán (1) / Đất bán (2) trước khi hiện loại; trang cho thuê không có bước này.
const sale = document.querySelector('input[name="listingSaleCategory"][value="' + group + '"]');
if (sale && !sale.checked) { pointerClick(document.querySelector('label[for="' + sale.id + '"]') || sale.closest('label') || sale); await delay(250); }
if (sale && !sale.checked) sale.click();
if (!radio.checked) { pointerClick(document.querySelector('label[for="' + radio.id + '"]') || radio); await delay(250); }
if (!radio.checked) radio.click();
return radio.checked ? { ok: true } : { layoutChanged: true, field: 'category' };
