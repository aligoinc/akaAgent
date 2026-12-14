// Bấm "Tiếp tục" tới khi trang sang bước __args[0] (0–5). Hộp hỏi AI hiện ở bước 1 thì chọn "Nhập form từ đầu"; trang còn kiểm nội dung trùng thì
// chờ rồi bấm lại. Trả { ok } | { errors } (trang báo ô sai / nội dung trùng) | { layoutChanged, field } | { pending }.
const want = Number(__args[0]);
const active = cfActive();
if (active >= want) return { ok: true, active };
const ai = cfId('aiEntryModal');
if (ai && ai.classList.contains('show')) {
  const manual = cfId('chooseManualBtn');
  if (manual && visible(manual)) pointerClick(manual);
  return { pending: true, ai: true };
}
const other = Array.from(document.querySelectorAll('.modal.show')).find(m => m.id !== 'aiEntryModal');
if (other) return { layoutChanged: true, field: 'modal:' + (other.id || 'unknown') };
const now = Date.now();
const last = window.__akaNextAt || 0;
if (last && now - last < 2500) return { pending: true, active };
const warning = cfId('duplicateContentWarning');
const checking = warning && warning.dataset.blockChecking ? norm(warning.dataset.blockChecking) : '';
const errors = cfErrors().filter(text => !checking || text !== checking);
if (last && window.__akaNextStep === active && errors.length) return { errors };
const btn = cfId('nextStepBtn');
if (!btn || !visible(btn)) return { layoutChanged: true, field: 'next' };
if (btn.disabled) return { pending: true, active };
window.__akaNextAt = now;
window.__akaNextStep = active;
pointerClick(btn);
return { pending: true, active };
