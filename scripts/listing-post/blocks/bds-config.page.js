// Bước 3 "Cấu hình & thanh toán": chọn gói (Tin Thường = type=5) và số ngày, đọc tổng tiền trang báo. __args: [mã gói, số ngày].
// Không bấm nút thanh toán. Trả { fee, feeText, packageType, days, durations, promo } | { pending } | lỗi.
const packageType = String(__args[0] || '5');
const days = Number(__args[1]) || 0;
if (isChallenge()) return { pending: true, challenge: true };
const cards = Array.from(document.querySelectorAll('div[data-tracking-id="click-choose-VIP"]')).filter(visible);
if (!cards.length) return { pending: true, layoutChanged: true, field: 'package' };
const card = cards.find(el => String(el.getAttribute('data-tracking-label') || '').split(/[,&]/).some(part => part.trim() === 'type=' + packageType));
if (!card) return { packageNotFound: packageType, packages: cards.map(el => el.getAttribute('data-tracking-label')).slice(0, 10) };
if (!/_selected/.test(card.className)) { pointerClick(card); await delay(800); }
if (!await waitFor(() => /_selected/.test(card.className), 4000)) return { layoutChanged: true, field: 'package_select' };
const durationOf = el => {
  const r = el.querySelector('input[type="radio"]');
  const fromValue = r ? Number(r.value) : NaN;
  if (Number.isFinite(fromValue) && fromValue > 0) return fromValue;
  const m = norm(el.innerText).match(/(\d+)\s*ngày/i);
  return m ? Number(m[1]) : null;
};
// Ô số ngày vẽ sau thẻ gói (chạy quét 09/12/2026: đọc ngay sau khi chọn gói thì có lúc chưa có, báo nhầm trang đổi giao diện): chờ tới 10 giây.
const durationEls = await waitFor(() => {
  const els = Array.from(document.querySelectorAll('div[data-tracking-id="click-choose-duration"]')).filter(visible);
  return els.length ? els : null;
}, 10000) || [];
const durations = durationEls.map(durationOf).filter(Boolean);
if (!durationEls.length) return { layoutChanged: true, field: 'duration' };
const target = days > 0 ? durationEls.find(el => durationOf(el) === days) : durationEls.slice().sort((a, b) => (durationOf(a) || 999) - (durationOf(b) || 999))[0];
if (!target) return { daysNotFound: days, durations };
const radio = target.querySelector('input[type="radio"]');
if (!(radio && radio.checked)) { pointerClick(radio || target); await delay(800); }
// Tổng tiền: dòng có chữ "Tổng tiền" và số tiền ngay sau.
const totalFee = () => {
  const lines = String(document.body.innerText || '').split('\n').map(norm).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!/^Tổng tiền/i.test(lines[i])) continue;
    const same = lines[i].replace(/^Tổng tiền\s*:?/i, '').trim();
    const text = same && /\d/.test(same) ? same : (lines[i + 1] || '');
    const fee = parseMoney(text);
    if (fee !== null) return { fee, feeText: text.slice(0, 60) };
  }
  return null;
};
const total = await waitFor(totalFee, 5000);
if (!total) return { layoutChanged: true, field: 'fee', durations };
const promoLine = String(document.body.innerText || '').split('\n').map(norm).find(line => /miễn phí|khuyến mãi/i.test(line) && line.length < 200) || '';
return { fee: total.fee, feeText: total.feeText, packageType, days: durationOf(target), durations, promo: promoLine };
