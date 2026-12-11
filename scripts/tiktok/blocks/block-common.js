// Hàm dùng chung, ghép đầu code mỗi block TikTok (bộ sinh nối chuỗi, không sửa tay trong DB).
// Chạy script trong trang theo từng lần ngắn: trang chưa sẵn sàng thì script trả { pending: true } ngay, block nghỉ rồi gọi lại tới hạn waitMs
// (cửa sổ chạy ngầm của tài khoản TikTok chạy script ngay, không đợi trang tải xong hẳn). Hết hạn thì trả kết quả lần cuối kèm timedOut.
async function evaluateReady(script, waitMs, ...args) {
  const started = Date.now();
  for (;;) {
    let result;
    try {
      result = await page.evaluate(script, ...args);
    } catch (error) {
      // Trang tự chuyển / tải lại giữa lúc chạy script (TikTok hay làm ngay sau khi mở): thử lại tới hạn.
      if (Date.now() - started >= waitMs) throw error;
      await helpers.sleep(700, signal);
      continue;
    }
    if (!result || !result.pending) return result || {};
    if (Date.now() - started >= waitMs) {
      const out = Object.assign({}, result, { timedOut: true });
      delete out.pending;
      return out;
    }
    await helpers.sleep(700, signal);
  }
}
// Mở trang rồi chờ script đọc xong (như evaluateReady). TikTok thỉnh thoảng trả tài liệu rỗng (<html><head></head><body></body></html>, đo
// 11/12/2026: mở lại cùng link thì bình thường): trang đã tải xong mà rỗng quá 5 giây thì mở lại, tối đa một lần.
async function openReady(url, script, waitMs, ...args) {
  for (let attempt = 0; ; attempt++) {
    await page.open(url, waitMs);
    const started = Date.now();
    let blankSince = 0;
    for (;;) {
      let result;
      try {
        result = await page.evaluate(script, ...args);
      } catch (error) {
        if (Date.now() - started >= waitMs) throw error;
        await helpers.sleep(700, signal);
        continue;
      }
      if (!result || !result.pending) return result || {};
      if (attempt === 0) {
        let blank = false;
        try {
          blank = await page.evaluate("return document.readyState === 'complete' && !(document.body && document.body.childElementCount) && document.documentElement.outerHTML.length < 300;");
        } catch (error) {
          blank = false;
        }
        if (!blank) blankSince = 0;
        else if (!blankSince) blankSince = Date.now();
        else if (Date.now() - blankSince >= 5000) break;
      }
      if (Date.now() - started >= waitMs) {
        const out = Object.assign({}, result, { timedOut: true });
        delete out.pending;
        return out;
      }
      await helpers.sleep(700, signal);
    }
  }
}
// Cuộn xuống cuối để trang tải thêm kết quả. Trang tìm kiếm của TikTok cuộn trong thẻ <main> (overflow auto), cuộn window không tải thêm
// (đo 11/12/2026): cuộn mọi phần tử cuộn được từ <main> trở lên, rồi cuộn window.
async function scrollToBottom() {
  await page.evaluate("let n = document.querySelector('main'); while (n) { const st = getComputedStyle(n); if (/(auto|scroll)/.test(st.overflowY) && n.scrollHeight > n.clientHeight + 10) n.scrollTop = n.scrollHeight; n = n.parentElement; } window.scrollTo(0, document.body.scrollHeight); return true;");
}
// Chỗ tìm phần tử (auto_elements, sửa ở màn Element khi TikTok đổi giao diện): đọc một lần mỗi block rồi đưa vào script trang.
async function tiktokSelectors() {
  const names = ['tiktok_captcha', 'tiktok_comment_icon', 'tiktok_comment_editor', 'tiktok_comment_post', 'tiktok_profile_video_item',
    'tiktok_search_video_item', 'tiktok_search_user_results', 'tiktok_like_icon'];
  const out = {};
  for (const name of names) out[name] = await helpers.element(name);
  return out;
}
