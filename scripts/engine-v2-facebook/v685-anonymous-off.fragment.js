// V685 (anh chốt 29/11/2026, ảnh + DOM yêu cầu 34 ngày 25/11): Facebook nhớ lựa chọn "Đăng ẩn danh" của lần trước, nên có nhóm mở hộp Tạo bài
// viết với công tắc đã bật và nút Đăng là "Gửi". Chiến dịch không bật đăng ẩn danh thì tắt công tắc trước khi bấm; không tắt được thì vẫn bấm
// "Gửi" (anh chốt: nút Gửi và nút Đăng là một). Chiến dịch bật ẩn danh thì block fb_enable_group_anonymous_post đã bật công tắc, ở đây không đụng.
let anonymousSwitchOff = null
if (vars.groupPostAnonymous !== true) {
  const anonymousSwitch = await helpers.element('fb_group_post_anonymous_switch')
  const anonymousSwitchOn = async () => await page.evaluate(`
    const result = document.evaluate(__args[0], document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
    for (let i = 0; i < result.snapshotLength; i++) {
      if (result.snapshotItem(i).getAttribute('aria-checked') === 'true') return true;
    }
    return false;
  `, anonymousSwitch)
  if (await anonymousSwitchOn()) {
    await page.click(anonymousSwitch)
    const switchOffStartedAt = Date.now()
    while (await anonymousSwitchOn() && Date.now() - switchOffStartedAt < 5000) await helpers.sleep(250, signal)
    anonymousSwitchOff = !(await anonymousSwitchOn())
    helpers.log(anonymousSwitchOff ? 'Đã tắt chế độ đăng ẩn danh mà nhóm tự bật' : 'Không tắt được chế độ đăng ẩn danh, vẫn bấm Gửi')
  }
}
