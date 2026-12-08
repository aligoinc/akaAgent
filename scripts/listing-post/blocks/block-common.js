// Hàm dùng chung, ghép đầu code mỗi block đăng tin BĐS (bộ sinh nối chuỗi, không sửa tay trong DB).
// Script trong trang chạy ngắn; trang chưa sẵn sàng thì trả { pending } và block gọi lại tới hạn (như block quét web).
async function evaluateReady(script, waitMs, ...args) {
  const started = Date.now();
  for (;;) {
    const result = await page.evaluate(script, ...args);
    if (!result || !result.pending) return result || {};
    if (Date.now() - started >= waitMs) {
      const out = Object.assign({}, result, { timedOut: true });
      delete out.pending;
      return out;
    }
    await helpers.sleep(800, signal);
  }
}
// Gõ chữ thật vào ô đã đánh dấu (xoá chữ cũ trước), rồi đọc lại giá trị trên trang.
async function typeInto(selector, text) {
  await page.type(selector, String(text), { clearFirst: true });
  await helpers.sleep(250, signal);
  return page.evaluate("var el = document.querySelector(__args[0]); return el ? String(el.value || el.textContent || '') : null;", selector);
}
