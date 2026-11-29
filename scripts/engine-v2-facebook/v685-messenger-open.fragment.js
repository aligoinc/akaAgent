  // V685 (anh chốt 29/11/2026, ảnh + DOM yêu cầu 17 / 18): đoạn chat cũ trước mã hoá đầu cuối không có ô nhập tin, chỗ đó là câu "Những tin nhắn
  // này được gửi trước khi đoạn chat được bảo mật…" và nút "Tiếp tục". Bản trước chỉ tìm nút 2 giây rồi bấm một lần, ảnh lúc lỗi vẫn còn nút.
  // Trong lúc chờ ô nhập tin (20 giây): thấy nút "Tiếp tục" thì bấm, tối đa 3 lần, cách nhau ít nhất 4 giây. Facebook hiện hộp đòi mã PIN thì
  // thử đóng hai lần; vẫn còn hộp mà không có ô nhập tin thì báo FB56 (tạm dừng chiến dịch). Đã bấm mà nút vẫn còn thì báo FB55 (bỏ qua người
  // này). Khung "Thiếu lịch sử chat – Nhập mã PIN" ở cột trái không phải hộp đòi mã: tài khoản có khung đó vẫn gửi tin được.
  const box = await helpers.element('fb_messenger_textbox')
  const continueButton = await helpers.element('FbMessengerContinueButton')
  const pinDialog = await helpers.element('FbMessengerPinDialog')
  const pinDialogClose = await helpers.element('FbMessengerPinDialogClose')
  const messengerVisible = async selector => await page.evaluate(`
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
  `, selector)
  vars.facebookMessengerContinueClicks = 0
  let textboxReady = false
  let pinCloseTries = 0
  let lastContinueClickAt = 0
  const chatOpenStartedAt = Date.now()
  while (true) {
    if (await page.$(box)) {
      textboxReady = true
      break
    }
    if (await messengerVisible(pinDialog)) {
      if (pinCloseTries < 2 && await messengerVisible(pinDialogClose)) {
        pinCloseTries++
        await page.click(pinDialogClose)
        await helpers.sleep(1500, signal)
        continue
      }
    } else if (vars.facebookMessengerContinueClicks < 3 && Date.now() - lastContinueClickAt >= 4000 && await messengerVisible(continueButton)) {
      await page.click(continueButton)
      vars.facebookMessengerContinueClicks++
      lastContinueClickAt = Date.now()
    }
    if (Date.now() - chatOpenStartedAt >= 20000) break
    await helpers.sleep(500, signal)
  }
  if (!textboxReady) {
    if (await messengerVisible(pinDialog)) throw new Error('Facebook yêu cầu nhập mã PIN của Messenger')
    if (vars.facebookMessengerContinueClicks > 0 && await messengerVisible(continueButton)) {
      throw new Error('Không mở được đoạn chat cũ để gửi tin cho người này')
    }
  }
  try {
    if (!textboxReady) await page.waitForSelector(box, { timeout: 1000 })
  } catch (textboxError) {
