// Sau khi block gõ tên đường: chọn gợi ý khớp (phần trước dấu phẩy là tên đường), không có thì "+ Thêm tên đường". __args: [tên đường, { noAdd }]
// (noAdd: bước kiểm lúc soạn tin, có nút "Thêm tên đường" là đủ, không bấm). Trả { street: 'ok' | 'added' } | { pending } | lỗi.
const wanted = String(__args[0] || '');
const items = Array.from(document.querySelectorAll('li[role="menuitem"]')).filter(visible);
if (!items.length) return { pending: true };
const head = li => norm(li.innerText).split(',')[0];
const hit = items.find(li => place(head(li)) === place(wanted)) || items.find(li => fold(head(li)) === fold(wanted));
if (hit) { pointerClick(hit); await delay(400); return { street: 'ok', text: norm(hit.innerText).slice(0, 120) }; }
const add = items.find(li => /Thêm tên đường/i.test(norm(li.innerText)));
if (add && __args[1] && __args[1].noAdd) return { street: 'added', clicked: false };
if (add) { pointerClick(add); await delay(400); return { street: 'added' }; }
return { street: 'not_found', options: items.slice(0, 30).map(li => head(li)).filter(Boolean) };
