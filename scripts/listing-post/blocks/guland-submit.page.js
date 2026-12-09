// Bấm "Đăng bán ngay" / "Cho thuê ngay" (chỉ gọi sau khi bộ chạy đã ghi dấu "sắp gửi"). Trang hỏi máy chủ tin trùng (check-dup), kiểm form, rồi
// mới gửi tin (create-3). Ghi lại câu trả lời của hai lượt đó để đọc kết quả. Không __args. Trả { clicked } | { notFound }.
const btn = glId('btn-save');
const $ = gl$();
if (!btn || !$ || !visible(btn)) return { notFound: true };
if (!window.__akaGlHooked) {
  window.__akaGlHooked = true;
  const record = (xhr) => { let json = xhr.responseJSON; if (!json) { try { json = JSON.parse(xhr.responseText); } catch (error) { json = null; } } return { at: Date.now(), status: xhr.status, json }; };
  $(document).ajaxSend((event, xhr, settings) => { if (/\/post\/create-3/.test(String(settings && settings.url))) window.__akaGlCreateSent = Date.now(); });
  $(document).ajaxComplete((event, xhr, settings) => {
    const url = String(settings && settings.url || '');
    if (/\/post\/check-dup/.test(url)) window.__akaGlDup = record(xhr);
    if (/\/post\/create-3/.test(url)) {
      window.__akaGlCreate = record(xhr);
      try { sessionStorage.setItem('akaGlCreate', JSON.stringify(window.__akaGlCreate)); } catch (error) { /* trang chặn */ }
    }
  });
}
window.__akaGlDup = null;
window.__akaGlCreate = null;
window.__akaGlCreateSent = 0;
try { sessionStorage.removeItem('akaGlCreate'); } catch (error) { /* trang chặn */ }
glCloseSwal();
window.__akaClickAt = Date.now();
pointerClick(btn);
return { clicked: true };
