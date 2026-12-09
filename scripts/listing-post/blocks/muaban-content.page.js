// Tiêu đề, mô tả (trang nhận khi rời ô). __args[0] = typed. Trả { ok } | { layoutChanged, field }.
const typed = __args[0] || {};
for (const [name, key] of [['title', 'title'], ['body', 'description']]) {
  const el = mbInput(name);
  if (!el) return { layoutChanged: true, field: key };
  mbFill(el, typed[key] || '');
  await delay(150);
}
return { ok: true };
