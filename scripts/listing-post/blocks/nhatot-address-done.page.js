// Bấm "Xong" của hộp địa chỉ, chờ hộp đóng, đọc lại địa chỉ đã điền. Không __args. Trả { address } | lỗi.
const done = Array.from(document.querySelectorAll('button[data-clad="Button"], button')).find(b => visible(b) && /^Xong$/i.test(norm(b.innerText)));
if (done) { pointerClick(done); await delay(600); }
if (!await waitFor(() => !addressModal(), 5000)) return { layoutChanged: true, field: 'address_close', errors: visibleErrors() };
const box = Array.from(document.querySelectorAll('textarea[placeholder="Chọn địa chỉ"]')).find(visible);
const address = box ? norm(box.value) : '';
if (!address) return { layoutChanged: true, field: 'address_value' };
return { address: address.slice(0, 200) };
