// Tiêu đề, mô tả. Không __args. Trả { marks } | { layoutChanged, field } | { contactMissing }.
const title = document.querySelector('#form-create-post textarea[name="title"]'), detail = document.querySelector('#form-create-post textarea[name="amenity"]');
if (!title || !detail) return { layoutChanged: true, field: !title ? 'title' : 'description' };
const phone = document.querySelector('#form-create-post input[name="user_create_phone"]');
if (!phone || !norm(phone.value)) return { contactMissing: true };
return { marks: { title: mark(title, 'title'), description: mark(detail, 'description') } };
