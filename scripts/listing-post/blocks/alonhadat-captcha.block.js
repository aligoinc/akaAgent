// Alonhadat: ghi mã an toàn khách gõ và hỏi trang mã có đúng không (chưa gửi tin). Sai thì lấy ảnh mã mới để hỏi lại khách.
// input: code. Trả { match: true } | { match: false, captcha } | { layoutChanged, field }.
const checked = await page.evaluate(__PAGE_CHECK_CAPTCHA__, String(input.code || ''));
if (!checked || checked.layoutChanged) return checked || { layoutChanged: true, field: 'captcha' };
if (checked.match) return { match: true };
const next = await evaluateReady(__PAGE_CAPTCHA__, 10000, true);
return { match: false, captcha: next.captcha || '' };
