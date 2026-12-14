// Bước 6: chọn "Tin Thường (miễn phí)" (trang chọn sẵn gói có phí), 1 tuần, đọc phí trang báo. Không bấm "Đồng ý đăng tin". Không __args.
// Trả { fee, package } | { packageNotFound } | { pending }.
const free = cfId('listingPackage_standard_free');
if (!free) return { packageNotFound: true };
if (!free.checked) { pointerClick(document.querySelector('label[for="listingPackage_standard_free"]') || free); await delay(300); }
if (!free.checked) return { pending: true };
const weeks = cfId('listingPackageWeeks');
if (weeks && weeks.value !== '1' && Array.from(weeks.options).some(o => o.value === '1')) cfSelect('listingPackageWeeks', '1');
const form = cfId('propertyForm');
const total = form && form.querySelector('[name="listing_package_total"]');
const chosen = form && form.querySelector('[name="listing_package_id"]');
if (!total || (chosen && chosen.value !== 'standard_free')) return { pending: true };
const fee = Number(String(total.value).replace(/[^\d]/g, ''));
return Number.isFinite(fee) ? { fee, package: 'standard_free' } : { pending: true };
