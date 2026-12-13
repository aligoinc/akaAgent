# V776: FB24 hộp thư Page nói rõ vì sao chưa gửi; trùng tên ra FB61

Tình trạng: **đã apply akachat 23:14:55 VN 12/12/2026** theo yêu cầu ("Apply V776"; sổ `20261212161440`, md5 sổ = file, không apply lại; chạy thử
trong giao dịch huỷ trước; FB61 = `auto_error` id 263, chính sách 737 / 738;
[biên nhận](../migrations/snapshots/engine-facebook-v776/apply-receipt.json)). Chỉ dữ liệu (khối 2885 + md5 đã duyệt của bước 20, mã lỗi, chính sách,
`engine.error_watch.knownCodes`), không đổi dấu hiệu lỗi, không DDL, không nạp lại schema.

## Vì sao

FB24 ghi trạng thái "Không tồn tại" với câu "Chưa xác minh được người nhận trên Page", trong khi khách vẫn có trên Page, nên khách hỏi lại.
Hiệu ứng thì đã đúng (đóng data, không tính lượt, không cộng chuỗi, nhóm báo cáo thất bại); chỉ nhãn và câu sai.

10 lượt FB24 từ lúc áp V773 (21:55–23:00 VN 12/12):

| Ca | Lượt | Ghi chú |
|---|---|---|
| Page có 2 cuộc trò chuyện đúng y tên khách | 5 | Khối không bấm dòng nào (không biết ai là khách) |
| Bấm dòng duy nhất, mở ra cuộc trò chuyện không phải tin nhắn | 3 | Tiêu đề khung chat là nội dung bài viết (200–1.057 ký tự); ảnh yêu cầu 110 là bình luận dưới quảng cáo |
| Facebook không hiện cuộc trò chuyện nào khi tìm tên | 2 | |

## Anh chốt (12/12/2026, qua hộp chọn)

- Trạng thái FB24: **Thất bại**.
- Tách ca trùng tên ra mã riêng.
- Câu trùng tên (FB61): "Page có nhiều cuộc trò chuyện cùng tên với khách này, chưa gửi để tránh gửi nhầm người".
- Câu FB24 (các ca còn lại): "Không mở được đúng cuộc trò chuyện của khách này trên Page nên chưa gửi".
- Không có câu bước tiếp theo.

## Sửa gì

1. Khối 2885 (bản "[engine]"; bộ cũ 2679 không đổi): Page có từ 2 dòng đúng y tên khách thì dừng ngay sau bước chọn dòng, không đọc tên khung chat,
   không nhập, không gửi, trả mã FB61 thẳng bằng `actionResult` (như V690 đã làm với khối này), không qua dấu hiệu lỗi nên lượt đang mở trước lúc
   apply cũng ra đúng FB61 (không có khoảng chuyển tiếp ra SYS99 như V774).
2. Mã mới FB61 `err_fb_page_inbox_duplicate_name`, chính sách hộp thư Page chép từ FB26: đóng data, ghi thất bại, không tính lượt, không cộng chuỗi,
   chạy tiếp. Thêm vào `engine.error_watch.knownCodes`.
3. FB24: dòng chính sách riêng cho hộp thư Page ghi "Thất bại" (`detail_mode` write, trạng thái 21) thay "Không tồn tại"; mọi hiệu ứng ghi rõ đúng
   như kết quả FB24 hôm nay. Câu mới ở `auto_error` (customer_title, noti) và chính sách. Dòng chính sách chung FB24 (357) không đổi.

### Chỗ hở tìm ra khi kiểm

Với khối đang chạy (V775), nếu Page có 2 dòng trùng tên khách và khung chat đang mở là khách trước cùng tên (danh sách có nhiều khách trùng tên),
bước đọc tên coi là đúng người và gửi tin cho khách trước. Dựng lại được trên hộp thư giả. Trên dữ liệu thật chưa xảy ra: 306 / 306 lượt gửi được
từ lúc áp V773 đều đã bấm đúng dòng của khách. V776 dừng trước bước đó nên hết chỗ hở này.

## Kiểm trên máy

- `CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/engine-v2-facebook/v776-smoke.cjs` (17 đạt):
  - PostgreSQL 17: từ chối khi V776 chưa apply / khối không phải V775 / câu FB24 đã khác; chỉ quyết định của FB61 (mới) và FB24 ở hộp thư Page
    đổi; FB61 ra y như FB26 trừ câu; dữ liệu đổi đúng chỗ, dấu hiệu và element không đổi; apply lần hai bị từ chối; bản gỡ trả về đúng.
  - Hộp thư giả: 90 ca V773 chạy y như V775 trừ 1 ca trùng tên (ra FB61, không nhập, không gửi); ca khung chat là khách trước cùng tên (V775 gửi
    nhầm, V776 không gửi); 5 bản cố tình làm hỏng đều bị bắt.
- `FB_DESKTOP_ONLY=V77 node scripts/engine-v2-facebook/desktop-fb-smoke.cjs` (bộ lập lịch Desktop thật, đường báo kết quả thật): FB24 sau V776
  cùng quyết định engine như trước trừ câu, trạng thái 21 "Thất bại"; 9 khách liền FB61 chạy hết, không tính lượt, không cộng chuỗi.

## Chưa làm

- Web (báo cáo lý do gửi không thành công, `packages/control-api/src/sendSuccessReport.ts`) chưa xếp FB61 (cả FB60) vào nhóm nào.
- Dòng FB24 đã ghi trước V776 giữ "Không tồn tại".

## Áp dụng / gỡ

| | md5 |
|---|---|
| Khối 2885 trước (V775) | `cba7b3598aae099d2dabecb79f74c91a` |
| Khối 2885 sau | `e43d2545c61d468f104ba5a1c5cb3a53` |
| `migration_v776_facebook_page_inbox_fb24_text.sql` | `3e3a65ed63c38b92dedb2f53fa126d04` |
| `rollback_v776_facebook_page_inbox_fb24_text.sql` | `babdfa58f76fbd5648d8a6ff5211cf0d` |

Sinh bằng `node scripts/build-v776-sql.cjs` (`--check` so tệp; nguồn kiểm `scripts/fixtures/engine-v2-facebook/v776-live-20261212.json`).
Sửa khối 2885 về sau thì dựng từ `require('./build-v776-sql.cjs').NEW_CODE`.
