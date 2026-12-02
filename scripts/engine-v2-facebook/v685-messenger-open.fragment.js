  // V685 (anh chốt 29/11/2026, ảnh + DOM yêu cầu 17 / 18): đoạn chat cũ trước mã hoá đầu cuối không có ô nhập tin, chỗ đó là câu "Những tin nhắn
  // này được gửi trước khi đoạn chat được bảo mật…" và nút "Tiếp tục". Bản trước chỉ tìm nút 2 giây rồi bấm một lần; DOM lúc lỗi vẫn còn nút
  // (XPath cũ khớp nút), nên không biết nút hiện muộn hơn 2 giây hay đã bấm mà Facebook không đổi. Trong lúc chờ ô nhập tin (20 giây): thấy nút
  // "Tiếp tục" thì bấm, tối đa 3 lần, cách nhau ít nhất 4 giây. Đã bấm mà nút vẫn còn thì báo FB55 (bỏ qua người này): 30 ngày tới 29/11 lỗi
  // này xen giữa các tin gửi được của cùng tài khoản (tài khoản 6968: 714 tin gửi được, 51 lần lỗi, không lần nào quá 2 data liền), tức theo
  // từng đoạn chat, không theo tài khoản. Chưa có ảnh / DOM nào của trường hợp Facebook đòi mã PIN khi mở đoạn chat nên chưa nhận diện
  // (hộp "Nhập mã PIN để khôi phục lịch sử chat" trong khung Messenger ở thanh đầu trang có cả trên trang nhóm của tài khoản vẫn hoạt động).
  const box = await helpers.element('fb_messenger_textbox')
  const continueButton = await helpers.element('FbMessengerContinueButton')
  const continueVisible = async () => await page.evaluate(`
    const result = document.evaluate(__args[0], document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
    for (let i = 0; i < result.snapshotLength; i++) {
      const el = result.snapshotItem(i);
      if (!el || el.nodeType !== 1) continue;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) return true;
    }
    return false;
  `, continueButton)
  vars.facebookMessengerContinueClicks = 0
  let textboxReady = false
  let lastContinueClickAt = 0
  const chatOpenStartedAt = Date.now()
  while (true) {
    if (await page.$(box)) {
      textboxReady = true
      break
    }
    if (vars.facebookMessengerContinueClicks < 3 && Date.now() - lastContinueClickAt >= 4000 && await continueVisible()) {
      await page.click(continueButton)
      vars.facebookMessengerContinueClicks++
      lastContinueClickAt = Date.now()
    }
    if (Date.now() - chatOpenStartedAt >= 20000) break
    await helpers.sleep(500, signal)
  }
  if (!textboxReady && vars.facebookMessengerContinueClicks > 0 && await continueVisible()) {
    throw new Error('Không mở được đoạn chat cũ để gửi tin cho người này')
  }
  try {
    if (!textboxReady) await page.waitForSelector(box, { timeout: 1000 })
  } catch (textboxError) {
