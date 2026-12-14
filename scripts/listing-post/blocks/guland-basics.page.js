// Chế độ "Đăng công khai", Cần bán / Cho thuê, "Bạn là" (Chính chủ / Môi giới), Tin thường, loại BĐS. __args[0] = values, __args[1] = nhãn "Bạn là".
// Trả { ok } | { layoutChanged, field }.
const values = __args[0] || {};
const poster = norm(__args[1] || '');
const $ = gl$();
const radio = (name, value) => document.querySelector('#form-create-post input[name="' + name + '"][value="' + value + '"]');
const check = el => { if (!el.checked) { pointerClick(el.closest('label') || el); } if (!el.checked) { el.checked = true; $(el).trigger('change'); } return el.checked; };
const pub = radio('is_public', '1');
if (!pub || !check(pub)) return { layoutChanged: true, field: 'is_public' };
const method = values.deal && values.deal.code ? radio('method', values.deal.code) : null;
if (!method || !check(method)) return { layoutChanged: true, field: 'deal' };
if (poster) {
  const want = fold(poster);
  const user = Array.from(document.querySelectorAll('#form-create-post input[name="user_type"]'))
    .find(r => fold((r.closest('label') || document.querySelector('label[for="' + r.id + '"]') || {}).innerText || '') === want);
  if (!user || !check(user)) return { layoutChanged: true, field: 'poster' };
}
const free = radio('post_type_vip', '1');
if (!free || !check(free)) return { layoutChanged: true, field: 'package' };
const code = values.category && values.category.code ? String(values.category.code) : '';
const type = glId('Form__SelectPropertyType');
const option = type && Array.from(type.options).find(o => o.value === code);
if (!option || option.disabled) return { layoutChanged: true, field: 'category' };
if (!glSet(type, code)) return { layoutChanged: true, field: 'category' };
return { ok: true };
