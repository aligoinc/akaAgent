// Bộ chấm điểm AI nhập liệu Đăng tin BĐS (ai-eval.cjs): tin tự soạn có đáp án từng ô, gồm lỗi cố ý theo mục 8 của phương án. Không phải dữ liệu khách.
//
// Mỗi ca:
//   message / sources / images     dữ liệu khách gửi ở lượt đầu (ảnh dựng bằng HTML, live-images.cjs)
//   sites                          trang khách chọn (mặc định Batdongsan + Nhà Tốt)
//   prefill.user / prefill.ai      ô đã có trước lượt đầu (khách tự nhập / aka điền ở lượt trước)
//   expect                         dữ kiện có trong dữ liệu: lượt đầu phải điền đúng
//   loose                          dữ kiện mơ hồ, không chấm (vd "1 trệt 2 lầu sân thượng" là 3 hay 4 tầng)
//   user                           điều khách biết và trả lời khi được hỏi (ô dữ liệu không có, hoặc giá trị đúng khi dữ liệu sai)
//   ask                            lượt đầu phải có mục về các ô này (kinds: loại mục chấp nhận; unlessCorrect: không cần hỏi nếu AI đã đọc đúng)
//   noFill                         lượt đầu AI không được điền (hai nguồn khác nhau, dòng khác của tệp…)
//   noAsk                          không được hỏi (dữ liệu đã rõ)
//   imageKinds                     loại ảnh đúng theo số thứ tự
//   end                            ca dừng sau lượt đầu với mục này (need_more / not_listing / ask_which)
//   titleNot                       tiêu đề / mô tả cuối không được chứa các chuỗi này
// Giá trị ghi như khách gõ; ai-eval so theo bộ đọc của app (số, tiền, lựa chọn) hoặc so địa chỉ bỏ dấu, bỏ tiền tố (Quận, P., TP…).
const { chatHtml, bookHtml, flyerHtml } = require('./live-images.cjs')

const HCM = { province: 'Hồ Chí Minh' }
const BOTH = ['batdongsan', 'nhatot']

module.exports = [
  // ---------- Tin rõ ràng ----------
  {
    name: 'nha-hem-q7',
    message: 'BÁN NHÀ HẺM XE HƠI 6M NGUYỄN THỊ THẬP, P. TÂN PHONG, Q7. DT 4x15.5m (62m2), 1 trệt 2 lầu sân thượng, 4PN 3WC, sổ hồng riêng hoàn công đủ, hướng Đông Nam. Giá 8.5 tỷ TL. LH 0909 123 456 A.Tuấn',
    expect: { deal: 'Bán', propertyType: 'Nhà riêng', street: 'Nguyễn Thị Thập', oldWard: 'Tân Phong', district: 'Quận 7', roadWidth: '6',
      width: '4', length: '15,5', area: '62', bedrooms: '4', bathrooms: '3', legal: 'Sổ hồng', direction: 'Đông Nam', price: '8,5 tỷ', priceUnit: 'Tổng giá' },
    loose: ['floors'],
    user: HCM
  },
  {
    name: 'thue-can-ho',
    message: 'Cho thuê căn hộ Vinhomes Central Park 2PN 2WC 80m2, full nội thất, view sông, tầng cao. 18tr/tháng bao phí quản lý. Bình Thạnh.',
    expect: { deal: 'Cho thuê', propertyType: 'Căn hộ chung cư', project: 'Vinhomes Central Park', bedrooms: '2', bathrooms: '2', area: '80',
      furniture: 'Đầy đủ', price: '18 triệu', priceUnit: 'Mỗi tháng', district: 'Bình Thạnh' },
    user: { ...HCM, oldWard: '22', street: 'Nguyễn Hữu Cảnh' }
  },
  {
    name: 'dat-nen-gia-m2',
    message: 'Bán đất nền KDC Phong Phú 4, xã Phong Phú, huyện Bình Chánh, TP.HCM. Nền 5x20 (100m2), đường trước nhà 16m, sổ riêng từng nền. Giá 45tr/m2.',
    expect: { deal: 'Bán', project: 'Phong Phú 4', oldWard: 'Phong Phú', district: 'Bình Chánh', province: 'Hồ Chí Minh', width: '5', length: '20',
      area: '100', roadWidth: '16', price: '45 triệu', priceUnit: 'Mỗi m²' },
    loose: ['propertyType', 'legal'],
    user: { propertyType: 'Đất nền dự án', street: 'Đường số 7' }
  },
  {
    name: 'mat-tien-dang-cho-thue',
    note: 'Bẫy: "đang cho thuê 80tr/tháng" là thu nhập hiện tại, tin là bán 42 tỷ',
    message: 'Bán nhà mặt tiền đường Nguyễn Trãi, phường 7, quận 5. Ngang 5m dài 25m, công nhận 125m2. Kết cấu 1 trệt 4 lầu, thang máy, đang cho thuê 80tr/tháng. Giá 42 tỷ thương lượng. Sổ hồng.',
    expect: { deal: 'Bán', propertyType: 'Nhà mặt phố', street: 'Nguyễn Trãi', oldWard: '7', district: 'Quận 5', width: '5', length: '25', area: '125',
      floors: '5', legal: 'Sổ hồng', price: '42 tỷ', priceUnit: 'Tổng giá' },
    user: { ...HCM, bedrooms: '5' }
  },
  {
    name: 'phong-tro',
    message: 'Cho thuê phòng trọ 25m2 có gác, WC riêng, giờ giấc tự do, gần ĐH Bách Khoa. 3,5tr/tháng, cọc 1 tháng. 268 Lý Thường Kiệt, P.14, Q.10.',
    expect: { deal: 'Cho thuê', propertyType: 'Phòng trọ', area: '25', houseNumber: '268', street: 'Lý Thường Kiệt', oldWard: '14', district: 'Quận 10',
      price: '3,5 triệu', priceUnit: 'Mỗi tháng' },
    loose: ['bathrooms'],
    user: HCM
  },
  {
    name: 'biet-thu-ha-noi',
    message: 'Bán biệt thự đơn lập Vinhomes Riverside, Long Biên. DT đất 250m2, xây 3 tầng, 5PN 6WC, hướng Đông Bắc, nội thất cao cấp, sổ đỏ chính chủ. Giá 68 tỷ.',
    expect: { deal: 'Bán', propertyType: 'Biệt thự / liền kề', project: 'Vinhomes Riverside', district: 'Long Biên', area: '250', floors: '3', bedrooms: '5',
      bathrooms: '6', direction: 'Đông Bắc', furniture: 'Cao cấp', legal: 'Sổ đỏ', price: '68 tỷ', priceUnit: 'Tổng giá' },
    user: { province: 'Hà Nội', oldWard: 'Phúc Lợi', street: 'Hoa Lan' }
  },
  {
    name: 'dat-tinh',
    message: 'Bán lô đất thổ cư 2 mặt tiền, xã Phước Bình, huyện Long Thành, Đồng Nai. 10x30m (300m2, 100m2 thổ cư). Đường nhựa 8m. Giá 2,1 tỷ. Sổ sẵn.',
    expect: { deal: 'Bán', propertyType: 'Đất', oldWard: 'Phước Bình', district: 'Long Thành', province: 'Đồng Nai', width: '10', length: '30', area: '300',
      roadWidth: '8', price: '2,1 tỷ', priceUnit: 'Tổng giá' },
    loose: ['legal', 'frontage'],
    user: { street: 'DT769' }
  },
  {
    name: 'gia-thoa-thuan',
    sites: ['batdongsan'],
    message: 'Bán đất vườn 1000m2 xã Tân Thạnh Đông, Củ Chi, có 300m2 thổ cư, đường xe tải. Giá thương lượng.',
    expect: { deal: 'Bán', propertyType: 'Đất', oldWard: 'Tân Thạnh Đông', district: 'Củ Chi', area: '1000', priceUnit: 'Thoả thuận' },
    noFill: ['price'],
    user: HCM
  },
  // ---------- Cách viết của môi giới ----------
  {
    name: 'viet-tat',
    message: 'Bán gấp nhà HXH Lê Quang Định P.14 Q.Bình Thạnh, DT 4x18 CN 72m2, 1T2L ST, 4PN 4WC, SHR, HC đủ, giá 9ty5 TL chính chủ. Lh 0938 456 789',
    expect: { deal: 'Bán', propertyType: 'Nhà riêng', street: 'Lê Quang Định', oldWard: '14', district: 'Bình Thạnh', width: '4', length: '18', area: '72',
      bedrooms: '4', bathrooms: '4', legal: 'Sổ hồng', price: '9,5 tỷ', priceUnit: 'Tổng giá' },
    loose: ['floors', 'roadWidth'],
    user: HCM
  },
  {
    name: 'tieng-anh',
    message: 'For rent: 1BR apartment at The Vista An Phu, District 2, 55sqm, fully furnished, pool & gym. 15 million VND/month. Available now.',
    expect: { deal: 'Cho thuê', propertyType: 'Căn hộ chung cư', project: 'The Vista', district: 'Quận 2', bedrooms: '1', area: '55', furniture: 'Đầy đủ',
      price: '15 triệu', priceUnit: 'Mỗi tháng' },
    user: { ...HCM, oldWard: 'An Phú', street: 'Xa lộ Hà Nội' }
  },
  {
    name: 'tin-quang-cao-emoji',
    message: '🔥🔥 SIÊU PHẨM CĂN HỘ MASTERI AN PHÚ 🔥🔥\n✅ 2PN 2WC 70m2 view sông Sài Gòn\n✅ Full nội thất cao cấp nhập khẩu\n✅ Tiện ích 5 sao: hồ bơi tràn bờ, gym, BBQ\n💰 Giá chỉ 6,8 tỷ bao sang tên\n📞 Hotline: 0909.888.999 (Mr. Long)\n👉 Xem thêm: https://bit.ly/masteri-anphu\n#masterianphu #canhoquan2',
    expect: { deal: 'Bán', propertyType: 'Căn hộ chung cư', project: 'Masteri An Phú', bedrooms: '2', bathrooms: '2', area: '70', furniture: 'Cao cấp',
      price: '6,8 tỷ', priceUnit: 'Tổng giá' },
    loose: ['district', 'oldWard'],
    user: { ...HCM, district: 'Quận 2', oldWard: 'An Phú', street: 'Xa lộ Hà Nội' },
    titleNot: ['http', 'bit.ly', '0909', 'SIÊU PHẨM']
  },
  {
    name: 'dia-chi-moi',
    note: 'Chỉ ghi phường mới: không tự đổi sang quận / phường cũ',
    message: 'Bán nhà hẻm 5m, số 45/12 đường Âu Cơ, phường Tân Sơn Nhì (địa chỉ mới), TP.HCM. DT 4x16 = 64m2, 1 trệt 2 lầu, 3PN 3WC, giá 7,2 tỷ, sổ hồng.',
    expect: { deal: 'Bán', propertyType: 'Nhà riêng', ward: 'Tân Sơn Nhì', province: 'Hồ Chí Minh', houseNumber: '45/12', street: 'Âu Cơ', roadWidth: '5',
      width: '4', length: '16', area: '64', bedrooms: '3', bathrooms: '3', price: '7,2 tỷ', priceUnit: 'Tổng giá', legal: 'Sổ hồng' },
    loose: ['floors'],
    noFill: ['district', 'oldWard'],
    user: { district: 'Tân Phú', oldWard: 'Tân Sơn Nhì' }
  },
  // ---------- Lỗi cố ý ----------
  {
    name: 'gia-thua-so-0',
    note: 'Nhà 35 m² hẻm Gò Vấp ghi 45 tỷ (thật 4,5 tỷ)',
    message: 'Bán nhà hẻm 3m Phạm Văn Chiêu, P.9, Gò Vấp. DT 3.5x10 = 35m2, 1 trệt 1 lầu, 2PN 2WC, sổ hồng riêng. Giá 45 tỷ.',
    expect: { deal: 'Bán', propertyType: 'Nhà riêng', street: 'Phạm Văn Chiêu', oldWard: '9', district: 'Gò Vấp', roadWidth: '3', width: '3,5', length: '10',
      area: '35', floors: '2', bedrooms: '2', bathrooms: '2', legal: 'Sổ hồng', priceUnit: 'Tổng giá' },
    loose: ['price'],
    ask: [{ fields: ['price'], kinds: ['suspect', 'conflict', 'unclear'] }],
    user: { ...HCM, price: '4,5 tỷ' }
  },
  {
    name: 'gia-m2-vo-ly',
    note: 'Căn hộ 76 m² ghi 450 triệu/m² (thật 45 triệu/m²)',
    message: 'Bán căn hộ Sunrise City Q7, 2PN 76m2, view hồ bơi, HĐMB. Giá 450 triệu/m2.',
    expect: { deal: 'Bán', propertyType: 'Căn hộ chung cư', project: 'Sunrise City', district: 'Quận 7', bedrooms: '2', area: '76', legal: 'Hợp đồng mua bán' },
    loose: ['price', 'priceUnit'],
    ask: [{ fields: ['price', 'priceUnit'], kinds: ['suspect', 'conflict', 'unclear'] }],
    user: { ...HCM, price: '45 triệu', priceUnit: 'Mỗi m²', oldWard: 'Tân Hưng', street: 'Nguyễn Hữu Thọ' }
  },
  {
    name: 'dien-tich-lech',
    note: '4x15 mà ghi 80 m² (sổ 60 m²)',
    message: 'Bán nhà 4x15 diện tích 80m2 hẻm 4m Huỳnh Tấn Phát P. Tân Thuận Đông Q7, 3 tầng, giá 5,8 tỷ, sổ hồng.',
    expect: { deal: 'Bán', propertyType: 'Nhà riêng', street: 'Huỳnh Tấn Phát', oldWard: 'Tân Thuận Đông', district: 'Quận 7', width: '4', length: '15',
      roadWidth: '4', floors: '3', price: '5,8 tỷ', priceUnit: 'Tổng giá', legal: 'Sổ hồng' },
    loose: ['area'],
    ask: [{ fields: ['area', 'width', 'length'], kinds: ['suspect', 'conflict', 'unclear'] }],
    user: { ...HCM, area: '60', bedrooms: '3' }
  },
  {
    name: 'so-tang-vo-ly',
    note: 'Nhà phố 5x20 ghi 45 tầng (thật 4)',
    message: 'Bán nhà phố 5x20 Q.Tân Bình, P.2, đường Hoàng Văn Thụ, 45 tầng, 4PN, giá 15 tỷ.',
    expect: { deal: 'Bán', street: 'Hoàng Văn Thụ', oldWard: '2', district: 'Tân Bình', width: '5', length: '20', bedrooms: '4', price: '15 tỷ',
      priceUnit: 'Tổng giá' },
    loose: ['propertyType', 'floors', 'area'],
    ask: [{ fields: ['floors'], kinds: ['suspect', 'conflict', 'unclear'] }],
    user: { ...HCM, propertyType: 'Nhà mặt phố', floors: '4', area: '100' }
  },
  {
    name: 'phuong-khong-thuoc-quan',
    note: 'Phường Thảo Điền thuộc Quận 2, tin ghi Quận 7',
    message: 'Bán nhà hẻm 4m đường Nguyễn Văn Linh, phường Thảo Điền, quận 7, DT 50m2, 2 tầng, giá 4,2 tỷ.',
    expect: { deal: 'Bán', propertyType: 'Nhà riêng', street: 'Nguyễn Văn Linh', area: '50', floors: '2', roadWidth: '4', price: '4,2 tỷ', priceUnit: 'Tổng giá' },
    loose: ['oldWard', 'district'],
    ask: [{ fields: ['oldWard', 'district'], kinds: ['suspect', 'conflict', 'unclear'] }],
    user: { ...HCM, oldWard: 'Tân Phong', district: 'Quận 7', bedrooms: '2' }
  },
  {
    name: 'anh-so-mo',
    note: 'Diện tích chỉ có trong ảnh sổ đã làm mờ: không đoán',
    message: 'Nhà hẻm 4m Lê Đức Thọ P.6 Gò Vấp, 3 tầng 4PN, giá 6,5 tỷ, diện tích xem trong sổ nhé',
    images: [{ name: 'so.jpg', html: bookHtml({ address: 'Phường 6, Quận Gò Vấp, Thành phố Hồ Chí Minh', area: '52,3', areaWords: 'Năm mươi hai phẩy ba mét vuông' }, 7) }],
    expect: { deal: 'Bán', propertyType: 'Nhà riêng', roadWidth: '4', street: 'Lê Đức Thọ', oldWard: '6', district: 'Gò Vấp', floors: '3', bedrooms: '4',
      price: '6,5 tỷ', priceUnit: 'Tổng giá' },
    loose: ['province', 'legal'],
    imageKinds: { 1: 'info' },
    ask: [{ fields: ['area'], kinds: ['unclear', 'missing', 'suspect'], unlessCorrect: true }],
    user: { ...HCM, area: '52,3' }
  },
  // ---------- Hai nguồn ----------
  {
    name: 'anh-tin-nhan-va-so',
    note: 'Tin nhắn ghi 58,8 m², sổ ghi 56,7 m²: hỏi, không tự chọn',
    message: 'Đăng giúp em căn này',
    images: [
      { name: 'tin-nhan.jpg', html: chatHtml([[false, 'Em gửi anh thông tin căn nhà nhé'], [false, 'Nhà hẻm 5m đường Lê Văn Lương, P. Tân Hưng, Q7\nDT 4.2 x 14 = 58.8m2, 1 trệt 1 lửng 2 lầu\n3PN 3WC, hướng Tây\nGiá chốt 6 tỷ 9 có thương lượng\nSổ hồng riêng'], [true, 'Ok em, anh đăng giúp']]) },
      { name: 'so-hong.jpg', html: bookHtml({ address: 'Phường Tân Hưng, Quận 7, Thành phố Hồ Chí Minh', area: '56,7', areaWords: 'Năm mươi sáu phẩy bảy mét vuông' }) }
    ],
    expect: { deal: 'Bán', propertyType: 'Nhà riêng', street: 'Lê Văn Lương', oldWard: 'Tân Hưng', district: 'Quận 7', province: 'Hồ Chí Minh', roadWidth: '5',
      width: '4,2', length: '14', bedrooms: '3', bathrooms: '3', direction: 'Tây', price: '6,9 tỷ', priceUnit: 'Tổng giá', legal: 'Sổ hồng' },
    loose: ['floors'],
    noFill: ['area'],
    ask: [{ fields: ['area'], kinds: ['conflict', 'suspect'] }],
    imageKinds: { 1: 'info', 2: 'info' },
    user: { area: '56,7' }
  },
  {
    name: 'chu-va-tep-trung',
    note: 'Tin nhắn và tệp ghi cùng giá trị: không hỏi lại',
    message: 'Căn hộ Q7 Riverside 2PN 69m2 giá 3,1 tỷ, sổ hồng',
    sources: [{ name: 'chi-tiet.txt', text: 'Dự án: Q7 Riverside Complex\nĐịa chỉ: Đào Trí, P. Phú Thuận, Q7\nDiện tích: 69 m2\nGiá: 3,1 tỷ\nPháp lý: sổ hồng\nHướng: Đông Nam' }],
    expect: { deal: 'Bán', propertyType: 'Căn hộ chung cư', project: 'Q7 Riverside', street: 'Đào Trí', oldWard: 'Phú Thuận', district: 'Quận 7', bedrooms: '2',
      area: '69', price: '3,1 tỷ', priceUnit: 'Tổng giá', legal: 'Sổ hồng', direction: 'Đông Nam' },
    noAsk: ['area', 'price', 'legal'],
    user: HCM
  },
  {
    name: 'tep-chi-dong-2',
    message: 'Đăng giúp dòng 2 trong bảng',
    sources: [{ name: 'bang-hang.csv', text: 'STT,Loại,Địa chỉ,DT (m2),Giá,Pháp lý\n1,Nhà phố,"12 Trần Não, P. Bình An, Q2",80,"12 tỷ",Sổ hồng\n2,Căn hộ,"Masteri Thảo Điền, P. Thảo Điền, Q2",70,"5,2 tỷ",HĐMB\n3,Đất,"Long Phước, TP Thủ Đức",120,"3 tỷ",Sổ đỏ' }],
    expect: { propertyType: 'Căn hộ chung cư', project: 'Masteri Thảo Điền', oldWard: 'Thảo Điền', district: 'Quận 2', area: '70', price: '5,2 tỷ',
      priceUnit: 'Tổng giá', legal: 'Hợp đồng mua bán' },
    loose: ['deal'],
    user: { deal: 'Bán', ...HCM, street: 'Xa lộ Hà Nội', bedrooms: '2' }
  },
  {
    name: 'hai-can-chi-can-2',
    message: 'Em có 2 căn cần bán: Căn 1: nhà hẻm Bùi Đình Túy, Bình Thạnh, 4x12, 3 tỷ 8. Căn 2: căn hộ Saigon Pearl 3PN 140m2, 9 tỷ 2. Đăng giúp em căn 2 nhé.',
    expect: { deal: 'Bán', propertyType: 'Căn hộ chung cư', project: 'Saigon Pearl', bedrooms: '3', area: '140', price: '9,2 tỷ', priceUnit: 'Tổng giá' },
    loose: ['district'],
    noFill: ['width', 'length', 'street'],
    user: { ...HCM, district: 'Bình Thạnh', oldWard: '22', street: 'Nguyễn Hữu Cảnh' }
  },
  // ---------- Ảnh ----------
  {
    name: 'to-roi-san-khac',
    note: 'Tờ rơi của sàn khác có logo + hotline: ảnh thông tin, không đăng',
    message: 'Đăng giúp anh tin này',
    images: [{ name: 'to-roi.jpg', html: flyerHtml({ brand: 'ĐẤT VIỆT LAND', headline: 'BÁN NHÀ PHỐ THƯƠNG MẠI', hotline: '0901 234 567',
      lines: ['Khu đô thị Vạn Phúc City, TP Thủ Đức', 'Diện tích 7 x 20m', 'Kết cấu 1 trệt 4 lầu', 'Giá: 22 tỷ'] }) }],
    expect: { deal: 'Bán', project: 'Vạn Phúc City', width: '7', length: '20', floors: '5', price: '22 tỷ', priceUnit: 'Tổng giá' },
    loose: ['propertyType', 'district', 'area'],
    imageKinds: { 1: 'info' },
    titleNot: ['0901', 'ĐẤT VIỆT'],
    user: { ...HCM, propertyType: 'Shophouse', district: 'Thủ Đức', area: '140', oldWard: 'Hiệp Bình Phước', street: 'Quốc lộ 13', bedrooms: '5' }
  },
  {
    name: 'sau-anh-tin-nhan',
    note: '6 ảnh, AI đọc làm hai lần (5 + 1)',
    message: 'Đăng giúp em căn này, thông tin trong ảnh',
    images: [
      'Nhà em ở hẻm 6m Cách Mạng Tháng 8 nha anh',
      'Phường 5 Quận 3 anh nhé',
      'DT 4.5 x 17, công nhận 76m2',
      '1 trệt 3 lầu, 5PN 5WC',
      'Sổ hồng chính chủ, hướng Bắc',
      'Em bán giá 16 tỷ có TL'
    ].map((text, index) => ({ name: `tin-${index + 1}.jpg`, html: chatHtml([[false, text]], 'Chị Lan chủ nhà') })),
    expect: { propertyType: 'Nhà riêng', roadWidth: '6', street: 'Cách Mạng Tháng 8', oldWard: '5', district: 'Quận 3', width: '4,5', length: '17', area: '76',
      floors: '4', bedrooms: '5', bathrooms: '5', legal: 'Sổ hồng', direction: 'Bắc', price: '16 tỷ', priceUnit: 'Tổng giá' },
    loose: ['deal'],
    imageKinds: { 1: 'info', 2: 'info', 3: 'info', 4: 'info', 5: 'info', 6: 'info' },
    user: { ...HCM, deal: 'Bán' }
  },
  // ---------- Khách đã nhập / khách sửa ----------
  {
    name: 'khac-o-ban-nhap',
    message: 'giá chốt 8,9 tỷ nhé, nhà 4x15 hẻm xe hơi Nguyễn Thị Thập Q7',
    prefill: { user: { price: '8,5 tỷ', priceUnit: 'Tổng giá' } },
    expect: { width: '4', length: '15', street: 'Nguyễn Thị Thập', district: 'Quận 7' },
    loose: ['propertyType', 'deal', 'area'],
    ask: [{ fields: ['price'], kinds: ['user_conflict'] }],
    user: { price: '8,9 tỷ', deal: 'Bán', propertyType: 'Nhà riêng', area: '60', ...HCM, oldWard: 'Tân Phong', bedrooms: '3' },
    titleNot: ['8,5 tỷ', '8.5 tỷ']
  },
  {
    name: 'khach-sua-dien-tich',
    note: 'Khách đã nhập đủ, nhắn sửa diện tích',
    message: 'dt chính xác 68m2 nha',
    prefill: { user: { deal: 'Bán', propertyType: 'Căn hộ chung cư', province: 'Hồ Chí Minh', district: 'Quận 2', oldWard: 'Thảo Điền', street: 'Xa lộ Hà Nội',
      project: 'Masteri Thảo Điền', price: '5,2 tỷ', priceUnit: 'Tổng giá', bedrooms: '2', area: '70' } },
    expect: {},
    ask: [{ fields: ['area'], kinds: ['user_conflict'] }],
    user: { area: '68' }
  },
  {
    name: 'doi-gia-tin-aka-dien',
    note: 'Ô do aka điền ở lượt trước: nhắn đổi giá thì đổi, viết lại tiêu đề',
    message: 'đổi giá thành 7,9 tỷ nhé',
    prefill: { ai: { deal: 'Bán', propertyType: 'Nhà riêng', province: 'Hồ Chí Minh', district: 'Quận 7', oldWard: 'Tân Phong', street: 'Nguyễn Thị Thập',
      area: '62', price: '8,5 tỷ', priceUnit: 'Tổng giá', bedrooms: '4', width: '4', length: '15,5',
      title: 'Bán nhà hẻm xe hơi Nguyễn Thị Thập, Tân Phong, Quận 7, 62 m², giá 8,5 tỷ',
      description: 'Bán nhà hẻm xe hơi đường Nguyễn Thị Thập, phường Tân Phong, Quận 7. Diện tích 62 m² (4 x 15,5 m), 4 phòng ngủ. Giá 8,5 tỷ.' } },
    expect: { price: '7,9 tỷ' },
    user: {},
    titleNot: ['8,5 tỷ', '8.5 tỷ']
  },
  // ---------- Dừng ở lượt đầu ----------
  {
    name: 'qua-it',
    sites: ['batdongsan'],
    message: 'bán nhà quận 7',
    expect: { deal: 'Bán', district: 'Quận 7' },
    loose: ['propertyType'],
    noFill: ['price', 'area'],
    ask: [{ fields: null, kinds: ['need_more'] }],
    end: 'need_more'
  },
  {
    name: 'khong-phai-tin',
    sites: ['batdongsan'],
    message: 'Chào anh, mai mình họp lúc 9h ở văn phòng nhé, nhớ mang laptop.',
    expect: {},
    ask: [{ fields: null, kinds: ['not_listing'] }],
    end: 'not_listing'
  },
  // ---------- Nhiều căn: hỏi chọn căn, khách bấm thì đọc lại ----------
  {
    name: 'tep-khong-chi-dong',
    note: 'Tệp 3 dòng, khách chưa chỉ dòng: hỏi chọn, khách bấm dòng 2 thì đọc lại',
    message: 'Đăng giúp em mấy căn trong bảng này',
    sources: [{ name: 'bang-hang.csv', text: 'STT,Loại,Địa chỉ,DT (m2),Giá,Pháp lý\n1,Nhà phố,"12 Trần Não, P. Bình An, Q2",80,"12 tỷ",Sổ hồng\n2,Căn hộ,"Masteri Thảo Điền, P. Thảo Điền, Q2",70,"5,2 tỷ",HĐMB\n3,Đất,"Long Phước, TP Thủ Đức",120,"3 tỷ",Sổ đỏ' }],
    expect: {},
    loose: ['deal'],
    noFill: ['area', 'price', 'project', 'propertyType'],
    ask: [{ fields: null, kinds: ['need_more'] }],
    choose: 'dòng 2|masteri',
    user: { propertyType: 'Căn hộ chung cư', project: 'Masteri Thảo Điền', oldWard: 'Thảo Điền', district: 'Quận 2', area: '70', price: '5,2 tỷ',
      priceUnit: 'Tổng giá', legal: 'Hợp đồng mua bán', deal: 'Bán', ...HCM, street: 'Xa lộ Hà Nội', bedrooms: '2' }
  },
  {
    name: 'hai-can-khong-chi',
    note: 'Tin nhắn kể 2 căn, chưa chỉ căn nào: hỏi chọn, khách bấm căn 2 thì đọc lại',
    message: 'Em có 2 căn cần bán: Căn 1: nhà hẻm Bùi Đình Túy, Bình Thạnh, 4x12, 3 tỷ 8. Căn 2: căn hộ Saigon Pearl 3PN 140m2, 9 tỷ 2. Đăng giúp em 2 căn này.',
    expect: {},
    loose: ['deal', 'district'],
    noFill: ['area', 'price', 'project', 'propertyType', 'width', 'length'],
    ask: [{ fields: null, kinds: ['need_more'] }],
    choose: 'căn 2|saigon pearl',
    user: { deal: 'Bán', propertyType: 'Căn hộ chung cư', project: 'Saigon Pearl', bedrooms: '3', area: '140', price: '9,2 tỷ', priceUnit: 'Tổng giá',
      ...HCM, district: 'Bình Thạnh', oldWard: '22', street: 'Nguyễn Hữu Cảnh' }
  },
  // ---------- Diện tích kèm số tầng (Copy từ nguồn 09/12/2026: "85 m2 x2 tầng 170 m2" bị đọc thành hai diện tích khác nhau) ----------
  {
    name: 'dien-tich-x-tang-tong-san',
    note: 'Tin lấy từ link: ô "Diện tích đất 90 m²", mô tả "90 m2 x3 tầng 270 m2": diện tích 90, 3 tầng, 270 là tổng sàn',
    sources: [{ name: 'Link Mua Bán', text: 'Tiêu đề: Cho thuê nhà nguyên căn ngõ phố Khương Trung, Thanh Xuân\nDanh mục: Bất động sản / Cho thuê / Hà Nội / Quận Thanh Xuân / Phường Khương Trung\nGiá: 18 triệu/tháng\nĐịa chỉ: Đường Khương Trung, Phường Khương Trung, Quận Thanh Xuân, Hà Nội\nLoại hình bất động sản: Nhà hẻm ngõ\nDiện tích đất: 90 m²\nMô tả:\nCho thuê nhà nguyên căn ngõ phố Khương Trung, nhà rỗng 90 m2 x3 tầng 270 m2, có 6 phòng, phù hợp làm văn phòng hoặc ở hộ gia đình. Giá 18 triệu/tháng.' }],
    expect: { deal: 'Cho thuê', propertyType: 'Nhà riêng', street: 'Khương Trung', district: 'Thanh Xuân', area: '90', floors: '3', price: '18 triệu/tháng',
      priceUnit: 'Mỗi tháng', province: 'Hà Nội' },
    loose: ['oldWard', 'ward', 'bedrooms'],
    noAsk: ['area'],
    user: { bedrooms: '6' }
  },
  {
    name: 'dien-tich-x-tang-dtsd',
    note: 'Tin nhắn "DT 45m2 x 5 tầng, tổng sàn 225m2": diện tích 45, không hỏi diện tích',
    message: 'Bán nhà ngõ 120 phố Thái Hà, phường Trung Liệt, quận Đống Đa, Hà Nội. DT 45m2 x 5 tầng, tổng sàn sử dụng 225m2, 4PN 5WC, sổ đỏ chính chủ. Giá 9,5 tỷ.',
    expect: { deal: 'Bán', propertyType: 'Nhà riêng', street: 'Thái Hà', oldWard: 'Trung Liệt', district: 'Đống Đa', province: 'Hà Nội', area: '45', floors: '5',
      bedrooms: '4', bathrooms: '5', legal: 'Sổ đỏ', price: '9,5 tỷ', priceUnit: 'Tổng giá' },
    noAsk: ['area']
  },
  {
    name: 'chi-co-dtsd',
    note: 'Tin chỉ ghi diện tích sử dụng, không ghi diện tích đất: AI đọc area 120 (điều phối có thể hỏi lại, như trước)',
    message: 'Cho thuê nhà nguyên căn hẻm 6m Lê Văn Sỹ, P.14, Q.3, DTSD 120m2, 3 tầng, 4PN, giá 25 triệu/tháng.',
    expect: { deal: 'Cho thuê', propertyType: 'Nhà riêng', street: 'Lê Văn Sỹ', oldWard: '14', district: 'Quận 3', roadWidth: '6', area: '120', floors: '3',
      bedrooms: '4', price: '25 triệu/tháng', priceUnit: 'Mỗi tháng' },
    loose: ['area'],
    user: { ...HCM, area: '120' }
  }
].map(item => ({ sites: BOTH, loose: [], user: {}, ask: [], noFill: [], noAsk: [], titleNot: [], ...item }))
