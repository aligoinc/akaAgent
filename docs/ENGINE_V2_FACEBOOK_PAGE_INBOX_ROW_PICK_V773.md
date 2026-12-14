# V773: bấm đúng dòng hội thoại của khách trong hộp thư Page

**Đã áp dụng trên akachat lúc 21:54:49 giờ Việt Nam ngày 12/12/2026** theo yêu cầu ("Áp dụng V773 rồi theo dõi đi"; sổ `20261212145440`, [biên nhận](../migrations/snapshots/engine-facebook-v773/apply-receipt.json)). Không áp dụng lại. Chỉ dữ liệu (khối 2885 và bước 20), dựng trên [V772](ENGINE_V2_FACEBOOK_PAGE_INBOX_REOPEN_V772.md). Không cần build Desktop, không nạp lại schema. Sửa khối này về sau thì dựng từ `require('./build-v773-sql.cjs').NEW_CODE`.

## Lỗi đang sửa

Từ lúc áp dụng V772 (19:50 ngày 12/12/2026) tới khoảng 21:50 có 10 lượt FB24 "Không tìm thấy đúng khách hàng trong inbox page", đều là khung chat đã tải xong mà hiện người khác:

- 6/10: khung chat hiện **khách của lượt ngay trước** trên cùng tài khoản.
- 1/10: tên trên khung chat chỉ khác tên khách ở chữ hoa / chữ thường.
- 3/10: chỗ đọc tên trả về một đoạn chữ dài 36 tới 192 chữ. Chưa biết vì sao, V772 chưa lấy mẫu ảnh cho loại này.

Cách khối chọn khách tới V772: gõ tên vào ô tìm kiếm, bấm kết quả khớp tên (việc này chỉ lọc danh sách hội thoại), nghỉ 3 giây rồi **bấm dòng đầu tiên của danh sách hội thoại**, không xem dòng đó là ai. Nếu danh sách chưa lọc xong thì dòng đầu là hội thoại mới nhất, thường là khách vừa nhắn ở lượt trước. V767 chặn ở bước xác minh nên không gửi nhầm, nhưng khách bị bỏ qua (FB24).

## Thử trên Page thật (12/12/2026, chỉ mở và đọc, không gửi)

Page thử của anh, trình duyệt của anh đã đăng nhập:

- Danh sách chưa lọc: mỗi dòng có `data-maiba-contact-id` (mã người, 15 chữ số) và tên người.
- Bấm kết quả tìm kiếm (đúng cách khối làm: `mousedown` + `mouseup`) thì danh sách đổi sang dạng lọc: một dòng, **không có** `data-maiba-contact-id`, có tên người.
- Bấm dòng đó thì `selected_item_id` trên địa chỉ đổi sang đúng mã người, tiêu đề đổi theo trong khoảng 0,1 giây.
- Mã khách lưu trong data chiến dịch là PSID (16–17 chữ số), không trùng mã trên dòng, nên chỉ so được theo tên.

## Khối 2885 làm gì khác V772

**Chọn dòng theo tên.** Sau 3 giây, tìm trong danh sách hội thoại những dòng (ngoài cùng, đang hiện) có một phần tử mang đúng tên khách (bỏ emoji, gộp khoảng trắng, không phân biệt hoa thường). Đúng một dòng thì bấm dòng đó. Chưa có thì xem lại mỗi 0,5 giây.

- Tới giây 8 vẫn không có dòng mang tên khách mà danh sách chỉ còn đúng một dòng, và dòng đó không phải hội thoại đang mở, thì bấm dòng đó (danh sách đã lọc nhưng Facebook ghi tên khác chút ít). Bước xác minh tên của V767 vẫn chặn nếu mở ra người khác.
- Từ hai dòng mang tên khách trở lên thì không bấm, để V767 xử lý như cũ.
- Không bấm được dòng nào thì không bấm gì. Trước đây dòng đầu luôn bị bấm.

**Kiểm cú bấm có ăn không.** 3 giây sau cú bấm, đọc lại `selected_item_id`:

- dòng chưa lọc có mã người mà địa chỉ không phải mã đó (`other`), hoặc địa chỉ vẫn là hội thoại đang mở trước cú bấm (`same`): bấm lại đúng một lần;
- còn lại không bấm thêm.

Khách đang mở sẵn ở lượt trước thì lượt này bấm hai lần, mất thêm 3 giây.

**So tên không phân biệt hoa thường** ở bước xác minh và ở chốt trước khi nhập, dán, đính ảnh và bấm gửi. Chốt địa chỉ hội thoại của V772 giữ nguyên.

**Lấy mẫu ảnh FB24 cho mọi lượt khung chat hiện người khác** (V772 chỉ lấy khi kẹt), cùng tỉ lệ 1/3, cùng hạn hết ngày 14/12/2026 giờ Việt Nam, chỉ trên Desktop 11.8.0. Để xem loại "đoạn chữ dài" ở trên là gì.

Không đổi câu chữ khách nhìn thấy, mã lỗi, chính sách, workflow 327, XPath, RPC hay khối 2679.

## Số đo trong kết quả bước

`rowPick`, không có tên hay mã người:

| Trường | Ý nghĩa |
| --- | --- |
| `rows`, `matches` | Số dòng đang hiện, số dòng mang tên khách ở lần xem cuối |
| `clicks` | Số cú bấm dòng (0, 1 hoặc 2) |
| `waitMs` | Thời gian từ lúc bấm kết quả tìm kiếm tới lúc bấm dòng (hoặc bỏ cuộc) |
| `single` | Bấm dòng duy nhất không mang tên khách (sau giây 8) |
| `opened` | `changed`: địa chỉ đổi sang hội thoại khác. `row`: đúng mã người của dòng. `same`, `other`: cú bấm không ăn (sau lần bấm lại). `unknown`: không đọc được địa chỉ. `none`: không bấm |

## Thử trên Page thật sau khi sửa

Chạy nguyên phần tìm, chọn dòng và xác minh của khối mới trên Page thử (cắt bỏ phần nhập và gửi, chặn tải lại trang):

| Ca | Kết quả |
| --- | --- |
| Khách thứ 5 trong danh sách, đang mở người khác | chọn đúng 1 dòng, `changed`, xác minh đúng ở lần đọc đầu, 17,5 giây |
| Tên 4 chữ | Facebook ra ngay bằng nguyên tên, như trên, 17,4 giây |
| Khách đang mở sẵn | bấm 2 lần (`same`), xác minh đúng, 20,3 giây |
| Tên khách viết hoa hết | chọn đúng dòng, xác minh đúng |
| Tên không có trên Page | tìm lại bằng tên rút gọn, báo không tìm thấy, không bấm dòng nào, ô tìm kiếm đã xoá |

## Mười lăm phút đầu sau khi áp dụng

21:54:50 tới 22:10:37 ngày 12/12/2026, 6 chiến dịch, 78 lượt: gửi được 88,5% (hai giờ trước khi áp dụng 86,0%). FB24 từ 13 lượt trong hai giờ trước còn 2, FB23 2.

- 67 lượt chọn dòng theo tên. 8 lượt danh sách lọc chậm hơn 3,5 giây (lâu nhất 8,9 giây), V773 chờ rồi bấm đúng dòng và gửi được; V772 đã bấm dòng đầu ở giây thứ 3. Chưa lượt nào phải bấm lại hay bấm dòng duy nhất.
- Hai lượt FB24 đều không do V773: một khách có **hai người trùng nguyên cả tên** cùng hiện trong danh sách đã lọc (cùng nhân viên có 2 mã khách mang đúng tên đó), V773 không bấm, còn V772 sẽ bấm dòng đầu và có thể gửi nhầm người trùng tên; một khách tên 2 chữ trùng với 10 người, danh sách không hiện dòng nào trong 8 giây, V772 cũng không bấm được.

## Áp dụng và gỡ

| Đối tượng | MD5 |
| --- | --- |
| Khối 2885 và bước 20 trước (V772) | `e653b7c1a5b98a3b94acd30862a2d0fa` |
| Khối 2885 và bước 20 sau | `ebbb9b3f2a3882515859022f1d3b9281` |
| [Migration](../migrations/migration_v773_facebook_page_inbox_row_pick.sql) | `92ad7eb21e38fa2556d983286cbd9244` |
| [Bản gỡ](../migrations/rollback_v773_facebook_page_inbox_row_pick.sql) | `0b248e2b8bbe9038b74f48f2b257e3f6` |

Nguồn lệch thì tự từ chối. Sau khi áp dụng 5 tới 10 phút phải so tỉ lệ gửi được, FB23 và FB24 theo từng chiến dịch ([v772-report.sql](../scripts/engine-v2-facebook/v772-report.sql)), xấu hơn thì gỡ ngay.

## Kiểm trên máy

```bash
node scripts/build-v773-sql.cjs --check
node scripts/engine-v2-facebook/v773-smoke.cjs
node scripts/engine-v2-facebook/v767-smoke.cjs --v773
node scripts/engine-v2-facebook/v767-replay.cjs --v773 5729ed9962f416a2 026e85ee4cd84258 cdfbae3046936635 e21f98da856cf705 8dfef8a7e725d0f1 c75cf942f8babf53
FB_DESKTOP_ONLY=V773 node scripts/engine-v2-facebook/desktop-fb-smoke.cjs
```

- PostgreSQL 17: từ chối nguồn lệch và chạy lặp, chạy thử rồi hủy, áp dụng, gỡ về đúng từng byte, áp dụng lại.
- Chromium, 90 ca. Danh sách hội thoại giả làm theo trang thật: dòng chưa lọc có mã người, dòng đã lọc không có. Ca mới: danh sách lọc chậm 4 giây, không bao giờ lọc mà khách có hoặc không có trong danh sách, chỉ còn khách trước, cú bấm đầu không ăn, cú bấm không bao giờ ăn, dòng mở ra người khác, tên chỉ khác hoa thường (trên dòng, trên khung chat), dòng đã lọc ghi tên khác, hai người trùng tên, dòng có khung lồng, hủy lúc đang chờ.
- 10 ca danh sách lọc ngay và tên đúng từng chữ chạy giống hệt V772. Trên V772 tái hiện được hai lỗi: mở nhầm khách trước khi danh sách lọc chậm, bỏ sót tên khác hoa thường.
- Cố tình làm hỏng 44 chỗ (33 của V772 và 11 chỗ mới), mỗi chỗ một bản: bản nào cũng có ca bắt được.
- Bài kiểm xác minh và bài phát lại của V767 chạy trên V773: 20/20 ca, 346/346 phép kiểm.
- Bộ lập lịch Desktop: lượt FB24 lấy mẫu `ok:false` có kèm `rowPick` cho cùng mã lỗi, lịch sử, tiến trình và chuỗi lỗi bằng 0 như lượt không lấy mẫu.
