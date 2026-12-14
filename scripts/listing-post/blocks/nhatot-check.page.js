// Đọc lại trước khi gửi: ô có báo lỗi không. Không __args. Trả { errors, title, price }.
const titleInput = document.querySelector('[data-aka-post="title"]');
const priceInput = document.querySelector('[data-aka-post="price"]');
return { errors: visibleErrors(), title: titleInput ? norm(titleInput.value).slice(0, 120) : '', price: priceInput ? norm(priceInput.value) : '' };
