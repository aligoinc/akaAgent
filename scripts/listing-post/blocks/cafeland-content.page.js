// Bước 4: đánh dấu Tiêu đề, Mô tả chi tiết để block gõ. Người liên hệ / SĐT trang điền sẵn theo tài khoản. Không __args.
// Trả { marks } | { contactMissing } | { layoutChanged, field }.
const title = cfId('listingTitle'), detail = cfId('description');
if (!title || !detail) return { layoutChanged: true, field: !title ? 'title' : 'description' };
const name = cfId('contactName'), phone = cfId('contactMobile');
if (!name || !phone || !norm(name.value) || !norm(phone.value)) return { contactMissing: true };
return { marks: { title: mark(title, 'title'), description: mark(detail, 'description') } };
