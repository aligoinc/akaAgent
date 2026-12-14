// Ảnh mẫu dựng bằng HTML (chụp bằng Chromium trong live-ai-lib.cjs shotImages): ảnh chụp tin nhắn, sổ hồng, tờ rơi. Không phải ảnh của khách.
const esc = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Ảnh chụp đoạn chat kiểu Zalo. lines: [[laMinh, chữ]]. */
const chatHtml = (lines, title = 'Anh Tuấn môi giới') => `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#e9eef5;font:16px/1.45 -apple-system,Segoe UI,sans-serif;width:520px;padding:18px">
<div style="background:#0068ff;color:#fff;padding:10px 14px;border-radius:8px 8px 0 0;font-weight:600">${esc(title)}</div>
${lines.map(([me, text]) => `<div style="display:flex;justify-content:${me ? 'flex-end' : 'flex-start'};margin:8px 0">
<div style="max-width:78%;padding:8px 12px;border-radius:12px;background:${me ? '#d6e8ff' : '#fff'};white-space:pre-wrap">${esc(text)}</div></div>`).join('')}
</body>`

/** Trang 2 của giấy chứng nhận (sổ hồng). blur: độ mờ (px) cho ca ảnh mờ. */
const bookHtml = ({ owner = 'Ông Nguyễn Văn A', parcel = '123', sheet = '45', address, area, areaWords, use = 'Đất ở tại đô thị' }, blur = 0) => `<!doctype html><meta charset="utf-8">
<body style="margin:0;background:#f7e6e6;font:15px/1.5 'Times New Roman',serif;width:600px;padding:24px;color:#600">
<div style="border:3px double #a33;padding:18px;${blur ? `filter:blur(${blur}px)` : ''}">
<div style="text-align:center;font-weight:700">CỘNG HOÀ XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
<div style="text-align:center;font-weight:700;margin:10px 0 14px;font-size:17px">GIẤY CHỨNG NHẬN<br>QUYỀN SỬ DỤNG ĐẤT, QUYỀN SỞ HỮU NHÀ Ở<br>VÀ TÀI SẢN KHÁC GẮN LIỀN VỚI ĐẤT</div>
<div>I. Người sử dụng đất, chủ sở hữu nhà ở: <b>${esc(owner)}</b></div>
<div>II. Thửa đất, nhà ở và tài sản khác gắn liền với đất</div>
<div>a) Thửa đất số: ${esc(parcel)} &nbsp; Tờ bản đồ số: ${esc(sheet)}</div>
<div>b) Địa chỉ: ${esc(address)}</div>
<div>c) Diện tích: <b>${esc(area)} m²</b> (Bằng chữ: ${esc(areaWords)})</div>
<div>d) Hình thức sử dụng: Sử dụng riêng</div>
<div>đ) Mục đích sử dụng: ${esc(use)}</div>
</div></body>`

/** Tờ rơi quảng cáo của một sàn môi giới (có logo + hotline). */
const flyerHtml = ({ brand, headline, lines, hotline }) => `<!doctype html><meta charset="utf-8">
<body style="margin:0;width:560px;font:17px/1.4 Arial,sans-serif;background:#0b3d2e;color:#fff;padding:0">
<div style="display:flex;align-items:center;gap:10px;padding:14px 18px;background:#fff;color:#0b3d2e;font-weight:800;font-size:22px">
<div style="width:38px;height:38px;border-radius:50%;background:#0b3d2e"></div>${esc(brand)}</div>
<div style="padding:18px;font-size:28px;font-weight:800;color:#ffd54a">${esc(headline)}</div>
${lines.map(line => `<div style="padding:4px 18px">• ${esc(line)}</div>`).join('')}
<div style="margin:16px 18px 18px;padding:12px;background:#ffd54a;color:#0b3d2e;font-weight:800;font-size:24px;text-align:center">HOTLINE ${esc(hotline)}</div>
</body>`

module.exports = { chatHtml, bookHtml, flyerHtml }
