// Tin mẫu tự soạn cho lần gọi AI thật (không phải dữ liệu khách). Ảnh dựng bằng HTML rồi chụp (ai-live-check.cjs).
const chatHtml = lines => `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#e9eef5;font:16px/1.45 -apple-system,Segoe UI,sans-serif;width:520px;padding:18px">
<div style="background:#0068ff;color:#fff;padding:10px 14px;border-radius:8px 8px 0 0;font-weight:600">Anh Tuấn môi giới</div>
${lines.map(([me, text]) => `<div style="display:flex;justify-content:${me ? 'flex-end' : 'flex-start'};margin:8px 0">
<div style="max-width:78%;padding:8px 12px;border-radius:12px;background:${me ? '#d6e8ff' : '#fff'};white-space:pre-wrap">${text}</div></div>`).join('')}
</body>`

const bookHtml = `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#f7e6e6;font:15px/1.5 'Times New Roman',serif;width:600px;padding:24px;color:#600">
<div style="border:3px double #a33;padding:18px">
<div style="text-align:center;font-weight:700">CỘNG HOÀ XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
<div style="text-align:center;font-weight:700;margin:10px 0 14px;font-size:17px">GIẤY CHỨNG NHẬN<br>QUYỀN SỬ DỤNG ĐẤT, QUYỀN SỞ HỮU NHÀ Ở<br>VÀ TÀI SẢN KHÁC GẮN LIỀN VỚI ĐẤT</div>
<div>I. Người sử dụng đất, chủ sở hữu nhà ở: <b>Ông Nguyễn Văn A</b></div>
<div>II. Thửa đất, nhà ở và tài sản khác gắn liền với đất</div>
<div>a) Thửa đất số: 123 &nbsp; Tờ bản đồ số: 45</div>
<div>b) Địa chỉ: Phường Tân Hưng, Quận 7, Thành phố Hồ Chí Minh</div>
<div>c) Diện tích: <b>56,7 m²</b> (Bằng chữ: Năm mươi sáu phẩy bảy mét vuông)</div>
<div>d) Hình thức sử dụng: Sử dụng riêng</div>
<div>đ) Mục đích sử dụng: Đất ở tại đô thị</div>
</div></body>`

/** Mỗi mẫu: chữ khách nhắn, nguồn tệp (nếu có), ảnh (HTML để chụp), ô khách đã tự nhập trước lượt này, điều muốn thấy. */
module.exports = [
  {
    name: 'ban-nha-hem-q7',
    message: 'BÁN NHÀ HẺM XE HƠI 6M NGUYỄN THỊ THẬP, P. TÂN PHONG, Q7. DT 4x15.5m (62m2), 1 trệt 2 lầu sân thượng, 4PN 3WC, sổ hồng riêng hoàn công đủ, hướng Đông Nam. Giá 8.5 tỷ TL. LH 0909 123 456 A.Tuấn',
    sites: ['batdongsan', 'nhatot'],
    expect: 'điền đủ ô chính; tiêu đề / mô tả không có SĐT; chỉ còn hỏi (nếu có) địa chỉ mới hoặc dự án'
  },
  {
    name: 'thue-can-ho-binh-thanh',
    message: 'Cho thuê căn hộ Vinhomes Central Park 2PN 2WC 80m2, full nội thất, view sông, tầng cao. 18tr/tháng bao phí quản lý. Bình Thạnh.',
    sites: ['batdongsan', 'nhatot'],
    expect: 'deal rent, apartment, priceUnit mỗi tháng, project Vinhomes Central Park; hỏi phường / đường cho Nhà Tốt'
  },
  {
    name: 'qua-it',
    message: 'bán nhà quận 7',
    sites: ['batdongsan'],
    expect: 'một mục need_more, không hỏi từng ô, không tự đặt giá'
  },
  {
    name: 'dat-nen-gia-m2',
    message: 'Bán đất nền KDC Phong Phú 4, xã Phong Phú, huyện Bình Chánh, TP.HCM. Nền 5x20 (100m2), đường trước nhà 16m, sổ riêng từng nền. Giá 45tr/m2.',
    sites: ['batdongsan', 'nhatot'],
    expect: 'project_land hoặc land, priceUnit mỗi m², roadWidth 16, area 100'
  },
  {
    name: 'khong-phai-tin',
    message: 'Chào anh, mai mình họp lúc 9h ở văn phòng nhé, nhớ mang laptop.',
    sites: ['batdongsan'],
    expect: 'notListing, mục not_listing, không điền gì'
  },
  {
    name: 'anh-tin-nhan-va-so',
    message: 'Đăng tin giúp em căn này',
    images: [
      { name: 'tin-nhan.jpg', html: chatHtml([[false, 'Em gửi anh thông tin căn nhà nhé'], [false, 'Nhà hẻm 5m đường Lê Văn Lương, P. Tân Hưng, Q7\nDT 4.2 x 14 = 58.8m2, 1 trệt 1 lửng 2 lầu\n3PN 3WC, hướng Tây\nGiá chốt 6 tỷ 9 có thương lượng\nSổ hồng riêng'], [true, 'Ok em, anh đăng giúp']]) },
      { name: 'so-hong.jpg', html: bookHtml }
    ],
    sites: ['batdongsan', 'nhatot'],
    expect: 'hai ảnh info; diện tích tin nhắn 58,8 vs sổ 56,7 thành mục hai nguồn khác nhau, không tự chọn'
  },
  {
    name: 'khac-o-ban-nhap',
    message: 'giá chốt 8,9 tỷ nhé, nhà 4x15 hẻm xe hơi Nguyễn Thị Thập Q7',
    prefill: { price: '8,5 tỷ', priceUnit: 'Tổng giá' },
    sites: ['batdongsan'],
    expect: 'AI không điền giá (ô bạn nhập); code tạo mục "Khác với ô bạn nhập"'
  },
  {
    name: 'tep-nhieu-dong',
    message: 'Đăng giúp dòng 2 trong bảng',
    sources: [{ name: 'bang-hang.csv', text: 'STT,Loại,Địa chỉ,DT (m2),Giá,Pháp lý\n1,Nhà phố,"12 Trần Não, P. Bình An, Q2",80,"12 tỷ",Sổ hồng\n2,Căn hộ,"Masteri Thảo Điền, P. Thảo Điền, Q2",70,"5,2 tỷ",HĐMB\n3,Đất,"Long Phước, TP Thủ Đức",120,"3 tỷ",Sổ đỏ' }],
    sites: ['batdongsan'],
    expect: 'chỉ đọc dòng 2 (căn hộ Masteri, 70 m², 5,2 tỷ, hợp đồng mua bán)'
  }
]
