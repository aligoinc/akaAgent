# V772: mở lại hội thoại kẹt và tìm bằng tên rút gọn trong hộp thư Page

**Đã áp dụng trên akachat lúc 19:50:26 giờ Việt Nam ngày 12/12/2026** (sổ `20261212125025`, [biên nhận](../migrations/snapshots/engine-facebook-v772/apply-receipt.json)). Không áp dụng lại. Trước khi áp dụng đã thử trên Page thật bằng tài khoản thử, chỉ tìm kiếm và mở hội thoại, không gửi tin. Dựng trên [V767](ENGINE_V2_FACEBOOK_PAGE_INBOX_V767.md), không liên quan [V768](ENGINE_V2_FACEBOOK_PAGE_INBOX_SEARCH_V768.md) đã gỡ.

## Đo được gì (chỉ đọc, 12/12/2026)

Chiến dịch 75024, 08:56 tới 18:14, 284 lượt: 143 gửi được, 79 FB24, 59 FB23 (gồm cả lượt bị V768 đóng nhầm), 3 SYS99.

- **Lượt kẹt đi thành từng đợt, không theo khách.** Sau một lượt gửi được, tỉ lệ lượt kế bị kẹt là 17/131. Sau một lượt kẹt, tỉ lệ đó là 47/74. Mỗi đợt 1 tới 6 lượt liền, kéo dài vài phút rồi tự hết.
- Trang hộp thư chỉ được mở một lần lúc 08:56 rồi dùng lại cho mọi khách. Chiến dịch 71740 (cùng Page, tài khoản khác) có đợt dài từ khoảng 06:00 tới 11:00 ngày 10/12.
- Chờ trong cùng trang gần như không cứu được: từ khi có V767, hai lượt tự hiện tên muộn (giây 10 và 13), các lượt kẹt còn lại đủ 15 giây vẫn kẹt.
- Vì vậy V772 tải lại trang chứ không chờ thêm hay bấm lại trong cùng trang. Vì sao phiên trang của khách bị đứng thì chưa biết, nhưng đã dựng lại được (mục dưới).
- **FB23 là chuyện khác, do cái tên.** Nó không đi theo đợt kẹt (12/74 sau lượt kẹt, 23/131 sau lượt gửi được). Sáu chiến dịch của khách này, 5 ngày, bỏ lúc V768 chạy:

  | Số chữ trong tên | Lượt | FB23 |
  | --- | ---: | ---: |
  | 2 | 4.816 | 2,2% |
  | 3 | 1.704 | 39,2% |
  | 4 | 470 | 41,9% |

  Mười chiến dịch của khách khác cũng vậy: 2,1% ở tên 2 chữ, 25,3% ở tên 3 chữ.
- **FB23 lặp lại đúng người.** Ở các chiến dịch nhắn lại cùng danh sách, khách tên từ 3 chữ từng bị FB23 thì lần sau bị tiếp 375/376 lượt, khách từng tìm ra chỉ hỏng 1/354. Gõ lại y nguyên tên đó không có ích.
- Hai DOM lúc kẹt (SYS99, 08:58 và 09:04): khung giữa có một phần tử vừa `role=progressbar` vừa `aria-busy=true`, tiêu đề trống, cột phải đã hiện tên khách, địa chỉ trang có `selected_item_id` là hội thoại đó.

## Thử trên Page thật (12/12/2026)

- **Ô tìm kiếm của Facebook không nhận tên đệm.** Trong 21 tên từ 3 chữ, 6 người có thật trong hộp thư mà gõ nguyên tên thì Facebook báo "Không tìm thấy kết quả nào". Gõ chữ đầu + chữ cuối ra đúng 5 người. Gõ hai chữ đầu hoặc hai chữ cuối không ra ai. Người thứ sáu gõ cách nào cũng không ra.
- Ô tìm kiếm khớp theo từng chữ, không kể thứ tự và dấu. Tên rút gọn có thể ra nhiều người (một tên ra 4 người), trong đó đúng một người trùng nguyên cả tên.
- Bấm kết quả chỉ lọc ra dòng hội thoại của người đó. Bấm dòng ấy mới mở hội thoại, và `selected_item_id` đổi cùng lúc với tiêu đề. Cột phải đổi chậm hơn khoảng 0,2 giây.
- **Dựng lại được lượt kẹt** bằng cách chặn WebSocket của trang (`gateway.facebook.com`, `edge-chat.facebook.com`) rồi mở một hội thoại cũ: khung giữa quay vòng mãi, cột phải hiện đúng tên, địa chỉ đúng mã hội thoại, tìm kiếm vẫn chạy. Giống ảnh lỗi của khách, trừ tiêu đề hiện tên người khác thay vì tên chung, nên V772 coi cả dạng này là kẹt. Đây là cách dựng lại, chưa phải bằng chứng máy khách mất WebSocket.
- Tải lại trang bằng địa chỉ ở trên cứu được: sau 2,7 giây hiện đúng tên, khung giữa đủ tin, địa chỉ giữ nguyên mã hội thoại.
- **Chạy nguyên phần tìm và xác minh của khối trên Page thật** (cắt bỏ phần nhập và gửi, đối chiếu mã băm): 2 người có tên đệm ra nhờ tên rút gọn và xác minh đúng ở lần đọc đầu, 1 người tên dài ra ngay không tìm lại, 1 người Facebook không trả ra thì báo không tìm thấy. Khi chặn WebSocket, khối nhận ra kẹt ở giây 7 và dựng đúng địa chỉ để mở lại, mở địa chỉ đó hiện đúng người. Bài này không chạy tiếp được qua lúc tải lại trang, đoạn sau đó mới kiểm trên trang giả.

## Khối 2885 làm gì thêm

**Khung chat kẹt.** Sau ít nhất hai lần đọc và 7 giây, nếu khung giữa còn đang tải và tiêu đề trống, là tên chung hoặc là tên người khác thì mở lại đúng hội thoại đó một lần bằng địa chỉ `…/latest/inbox/all?asset_id=<Page>&selected_item_id=<mã hội thoại>&thread_type=FB_MESSAGE`. Chỉ mở lại khi chắc địa chỉ đang chọn là của khách vừa bấm:

- địa chỉ thuộc đúng Page, đúng loại hội thoại Messenger;
- mã hội thoại đã đổi so với ngay trước cú bấm, hoặc cột phải hiện đúng tên khách;
- cột phải không hiện tên người khác.

Sau khi mở lại, xác minh từ đầu với hạn 15 giây riêng bằng các chốt của V767 (một tiêu đề duy nhất, đúng tên, khung giữa đã tải xong), thêm một chốt: địa chỉ phải đúng mã hội thoại đã mở lại. Chốt này kiểm ở cả bước xác minh lẫn trước khi nhập, dán, chọn ô thả ảnh và bấm gửi, nên người trùng tên cũng bị chặn. Trước đó chưa nhập gì nên không thể gửi hai lần.

Không cứu được thì kết quả như V767: tên chung ra FB24, tiêu đề trống ra SYS99. Lượt bị hủy thoát ngay, kể cả khi trang đang tải. Mỗi lượt kẹt dài thêm khoảng 8 giây nếu cứu được, tối đa khoảng 40 giây nếu không.

**Tìm nguyên tên không ra ai (không kết quả nào).** Lúc này chưa bấm gì nên tìm lại được.

- Tên từ 3 chữ: gõ lại một lần bằng chữ đầu + chữ cuối, dù Facebook có câu báo không tìm thấy hay không. Vẫn chỉ chọn người trùng **nguyên cả tên**. Nếu có từ hai người trùng nguyên cả tên thì không chọn ai, vẫn là FB23. Chọn được rồi vẫn phải qua hết các chốt xác minh tên của V767 trước khi nhập.
- Tên 1 hoặc 2 chữ: gõ lại một lần, chỉ khi danh sách trống trơn, không có cả câu "Không tìm thấy kết quả".
- Có kết quả mà không ai khớp tên thì như cũ. Không giới hạn số khung `_7znk`.

Một lượt tìm lại dài thêm khoảng 5 tới 8 giây.

**Ảnh và DOM khi không tìm thấy hoặc kẹt** (anh yêu cầu 12/12/2026).

- Desktop sau 11.8.0 (code đã có trong `dev_3`, chưa phát hành): chụp mọi lượt không tìm thấy (FB23) trước khi dọn ô tìm kiếm, và mọi lượt FB24. Trần 5 lần mỗi giờ cho cùng chiến dịch và mã lỗi. Không thêm dòng "📸" trong tiến trình.
- Desktop 11.8.0 chỉ chụp được khi khối trả `ok: false`, và mỗi lần như vậy để lại thêm một PNG khoảng 480 KB không tự dọn trên máy khách cùng một dòng "📸" trong tiến trình. Vì vậy chỉ lấy mẫu tới hết ngày 14/12/2026 (giờ Việt Nam): 1/10 lượt FB23 tên từ 3 chữ, 1/3 lượt FB23 tên 1–2 chữ, 1/3 lượt FB24 vẫn kẹt. Hết hạn thì tự tắt.

Ảnh và DOM nằm trên máy khách, không tự gửi lên, muốn xem phải tạo yêu cầu lấy về. Mã lỗi, lịch sử, chuỗi lỗi và câu báo không đổi.

Không đổi câu chữ khách nhìn thấy, chính sách, workflow 327, XPath, RPC hay khối 2679.

## Số đo trong kết quả bước

Không có tên, mã khách, mã hội thoại hay nội dung tin.

| Trường | Ý nghĩa |
| --- | --- |
| `headerCheck.reopen.result` | `saved`: mở lại rồi xác minh được. `failed`: vẫn kẹt hoặc ra người khác. `navigate_failed`: lỗi mạng lúc tải lại. `skipped`: không chắc là hội thoại vừa bấm nên không mở lại |
| `headerCheck.reopen.atMs`, `loadMs`, `ms` | Giây bắt đầu mở lại, thời gian tải trang, tổng thời gian |
| `headerCheck.reopen.card`, `selected` | Cột phải khớp tên không, mã hội thoại có đổi sau cú bấm không |
| `headerCheck.reopen.state`, `loading` | Trạng thái lần đọc cuối sau khi mở lại |
| `searchRetry` | `kind` (`short`: tên rút gọn, `same`: gõ lại y nguyên), `found`, `reads`, `count`, `ambiguous` (từ hai người trùng nguyên tên), `noResultText`, `ms`, `failed`. Không có trường này là không tìm lại |

Xem theo từng chiến dịch, trước và sau khi áp dụng: [v772-report.sql](../scripts/engine-v2-facebook/v772-report.sql).

## Áp dụng và gỡ

| Đối tượng | MD5 |
| --- | --- |
| Khối 2885 và bước 20 trước (V767) | `bf38ca1e679545d7d8c54108634a4c99` |
| Khối 2885 và bước 20 sau | `e653b7c1a5b98a3b94acd30862a2d0fa` |
| [Migration](../migrations/migration_v772_facebook_page_inbox_reopen.sql) | `e3350f51ca39322c82449e8d25e1c5ca` |
| [Bản gỡ](../migrations/rollback_v772_facebook_page_inbox_reopen.sql) | `5f79ce1426e040193a5e4fd56c9fe5e6` |

Chỉ dữ liệu, không nạp lại schema nên áp dụng giờ nào cũng được, không cần build Desktop. Nguồn lệch thì tự từ chối.

Sau khi áp dụng 5 tới 10 phút phải so tỉ lệ gửi được, FB23 và FB24 theo từng chiến dịch, xấu hơn thì gỡ ngay: FB23 và FB24 đóng khách mà không cộng chuỗi lỗi nên hỏng cả loạt cũng không chiến dịch nào tự dừng. Số nền từ 14:28 tới 18:40 ngày 12/12 (đang chạy V767): toàn bộ 83,6% của 2.136 lượt, riêng 75024 là 54,3% của 127 lượt.

## Mười phút đầu sau khi áp dụng

19:50:26 tới 20:01:14 ngày 12/12/2026, 8 chiến dịch, 79 lượt: 68 gửi được. Tìm bằng tên rút gọn chạy một lượt, ra đúng người trong 8 kết quả và gửi được. Chưa gặp lượt kẹt nào nên **phần mở lại chưa được chứng minh trên máy khách**. 11 lượt không gửi được đều không do V772: 6 lượt Facebook không cho gửi tới người đó, 2 lượt bắt đầu trước khi áp dụng, 1 tên 2 chữ không ra, 2 lượt thuộc hai lỗi cũ ở mục dưới.

Tới 20:58:33 cùng ngày, 8 chiến dịch đó gửi được 417/487 lượt (85,6%, hai giờ trước khi áp dụng là 82,6%). Tìm bằng tên rút gọn chạy 13 lượt: 8 khách ra đúng người và gửi được, 2 ca có từ hai người trùng nguyên tên nên không chọn (một ca trong 84 kết quả), 3 ca không ra. Vẫn chưa gặp lượt kẹt nào. Chiến dịch 75024, nơi hay kẹt nhất, đang tạm dừng, anh để khách tự bấm chạy lại.

## Chưa sửa

Hai lỗi dưới đây đã sửa ở [V773](ENGINE_V2_FACEBOOK_PAGE_INBOX_ROW_PICK_V773.md), áp dụng 21:54 ngày 12/12/2026.

Từ khi có V767, 39 lượt FB24 ở năm chiến dịch khác là loại khác: khung đã tải xong nhưng mở ra người khác, nhiều nhất là khách của lượt ngay trước. Cú bấm thứ hai bấm vào dòng đầu khi danh sách chưa lọc xong. V767 chặn đúng nên không gửi nhầm, nhưng khách đó bị bỏ qua.

Một loại khác hiếm hơn: tên trên hội thoại chỉ khác tên trong danh sách ở chữ hoa / chữ thường. Bước tìm không phân biệt hoa thường còn bước xác minh thì có, nên ra FB24.

## Kiểm trên máy

```bash
node scripts/build-v772-sql.cjs --check
node scripts/engine-v2-facebook/v772-smoke.cjs
node scripts/engine-v2-facebook/v767-smoke.cjs --v772
node scripts/engine-v2-facebook/v767-replay.cjs --v772 5729ed9962f416a2 026e85ee4cd84258 cdfbae3046936635 e21f98da856cf705 8dfef8a7e725d0f1 c75cf942f8babf53
FB_DESKTOP_ONLY=V772 node scripts/engine-v2-facebook/desktop-fb-smoke.cjs
```

- PostgreSQL 17: từ chối nguồn lệch và chạy lặp, chạy thử rồi hủy, áp dụng, gỡ về đúng từng byte, áp dụng lại.
- Chromium, 73 ca trên hộp thư giả ở đúng địa chỉ thật, mỗi kết quả tìm kiếm một khung `_7znk`: kẹt rồi mở lại được, kẹt mãi, mở lại ra người khác, ra người trùng tên, ra hai tiêu đề, lỗi mạng, trang không báo tải xong, hủy ở từng đoạn, đổi hội thoại giữa lúc chuẩn bị, dán, đính ảnh và gửi, tên có tên đệm, tên gần giống, hai người trùng nguyên tên. Bảy ca không kẹt chạy giống hệt V767.
- Cố tình làm hỏng 33 chỗ, mỗi chỗ một bản: bản nào cũng có ca bắt được.
- Bài kiểm xác minh và bài phát lại của V767 chạy trên V772: 20/20 ca, 346/346 phép kiểm.
- Bộ lập lịch Desktop: sáu lượt lấy mẫu liền cho cùng mã lỗi, lịch sử, tiến trình và chuỗi lỗi bằng 0 như lượt không lấy mẫu. Chạy trên cả mã nguồn `dev_3` và 11.8.0 đã phát hành.
- Phần đọc trang chạy đúng trên hai DOM thật lúc kẹt (ngoại tuyến, không lưu vào Git).
