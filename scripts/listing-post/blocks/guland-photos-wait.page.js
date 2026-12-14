// Chờ trang tải xong ảnh. __args[0] = số ảnh cần có. Trả { count } | { errors, count } | { pending, count }.
const want = Number(__args[0]) || 0;
const count = glId('image_reals') ? glId('image_reals').querySelectorAll('.h-rectangle').length : 0;
const swal = glSwal();
if (swal && !window.__kyGuiImageUploadInFlight) { glCloseSwal(); return { errors: [swal.text || swal.title || 'Không thể tải ảnh lên'], count }; }
if (window.__kyGuiImageUploadInFlight || count < want) return { pending: true, count };
return { count };
