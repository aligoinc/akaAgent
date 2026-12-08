# V709: số kết quả tìm kiếm và ảnh lỗi cho FB23 hộp thư Page (câu 26488)

03/12/2026. Anh duyệt "phần 1 + A". Apply akachat 09:50:45 VN 03/12 (sổ `20261203025044`, md5 sổ = file `07d6b9ec…`; [biên nhận](../migrations/snapshots/engine-facebook-v709/apply-receipt.json)); đã merge `dev_3` qua PR #892. Chỉ để điều tra, không sửa gì cho khách: mã FB23, câu cho khách, chính sách 356 giữ nguyên.

**Đã gỡ 09:56:30 VN 04/12/2026** theo yêu cầu ("Gỡ V709") bằng `migrations/rollback_v709_engine_facebook_page_inbox_search_check.sql`: block 2885 về bản V690 (`060031f3…`), md5 đã duyệt của bước 20 cùng bản, dòng sổ V709 đã xoá ([biên nhận gỡ](../migrations/snapshots/engine-facebook-v709/rollback-receipt.json)). Muốn bật lại thì apply lại file migration V709 (preflight đòi block đúng bản V690).

## Kết quả (03/12 09:50 → 04/12 09:43 VN)

- 2.513 lượt nhắn inbox Page, 481 FB23 (480 ở tổ chức 441). Theo `searchCheck`: 450 không có kết quả nào lúc đọc lẫn 2 giây sau (324 tên thường, 126 nhãn
  chung), 14 có kết quả khác tên, 6 có kết quả chứa tên, 4 hiện chậm, 3 lệch dấu / emoji, 4 chưa có số. Cách so tên và khoảng chờ của block không phải nguyên nhân.
- Ảnh + DOM (yêu cầu chẩn đoán 72, 74; 5 lượt): 3 lượt ô tìm kiếm hiện câu Facebook "Không tìm thấy kết quả" (1 nhãn chung, 2 tên thường); 2 lượt tên thường
  danh sách kết quả trống, không có câu đó, không có vòng tải trong cột danh sách, bước chạy 20 s và 31 s (lượt khác 6–10 s) và khung giữa còn đang tải: trang chậm.
  Hộp "Thẻ mới cho Business Agent" che trang ở 1 lượt nhưng tìm kiếm vẫn chạy.
- `searchCheck.progressbars` đếm vòng tải cả trang, gồm khung hội thoại, nên không dùng được để biết danh sách kết quả còn đang tải.
- Chỉ 16 / 41 lượt mẫu có ảnh: trần 5 ảnh / giờ / chiến dịch dùng khoá `<chiến dịch>:throw` (block trả `ok: false` không ném lỗi), FB26 cùng khoá dùng hết suất.
- Anh chốt 04/12: cả hai trường hợp giữ là FB23 "không tồn tại", không sửa block; gỡ V709.

## Vì sao

- FB23 (`err_fb_page_inbox_customer_not_found`) ở tổ chức 441 khoảng 17% lượt nhắn inbox Page, đều từ 22/11 (16,9% trước 30/11, 17,1% từ 30/11). Báo cáo
  cloud thấy "tăng từ 30/11" là do tổ chức 299 (4,2%) ngừng chạy.
- FB23 dồn ở cuối danh sách data: chia mỗi chiến dịch thành 5 phần theo thứ tự data, bỏ tên nhãn chung, lượt ban ngày: 3,7% / 5,2% / 12,0% / 18,7% / 32,6%.
  Danh sách khách inbox Page xếp theo tin gần nhất (`localAccountContactRepository.ts:406`), nên cuối danh sách là khách nhắn lâu nhất.
- 376/1.525 FB23 của 441 (30/11–03/12) có tên là nhãn chung "Người dùng Facebook"; không lượt thành công nào có tên này.
- Chưa phân biệt được "Facebook không trả ai" / "có kết quả mà lệch tên" / "kết quả hiện chậm": block 2885 không ghi số kết quả, và lượt FB23 không có ảnh
  vì block không trả `ok: false`. Block còn xoá ô tìm kiếm trong `finally` TRƯỚC khi trả kết quả, nên ảnh chụp sau block chỉ thấy hộp thư đã xoá tìm kiếm.

## Thay đổi (chỉ dữ liệu, mọi bản app chạy engine)

Block `[engine] fb_send_page_inbox_message` (2885), nhánh không tìm thấy khách; bộ cũ 2679 không đổi. Md5 2885 `060031f3…` (bản V690) → `5ac23fa6…`, md5 đã
duyệt của bước 20 theo bản mới.

1. Kết quả bước (`auto_run_steps.output`) có thêm `searchCheck`, chỉ số đếm, không tên:
   - `waitMs`: khoảng chờ trước khi đọc kết quả (`stepMs + 3000`);
   - `genericName`: tên khách là nhãn chung "Người dùng Facebook" / "Facebook User";
   - `now` (ngay lúc không thấy) và `late` (2 giây sau): `count` (phần tử khớp XPath kết quả), `visible`, `exact` (trùng nguyên văn như cách block so),
     `looseMatch` (trùng khi bỏ dấu, emoji, ký tự không phải chữ / số), `contains` (chứa tên / nằm trong tên), `progressbars` (vòng tải đang hiện).
   2 giây sau mới thấy đúng khách thì vẫn báo FB23 (chỉ ghi lại). Lượt bị ngắt trong 2 giây đó vẫn trả FB23 như cũ.
2. Lấy mẫu: mã data chia hết cho 10 thì trả thêm `ok: false, evidenceSample: true` và không xoá ô tìm kiếm. Desktop chụp JPEG + DOM như lỗi khác (trần 3 mỗi
   lượt, 5 mỗi giờ mỗi chiến dịch; mã ảnh vào `auto_engine_outcomes.signal.screenshotId`). Lượt data sau tự xoá ô tìm kiếm (`prepareInboxSearch`).
   Bộ dựng lịch sử Desktop vẫn ra "không tồn tại" (`out.ok !== true`), dấu hiệu `message` vẫn ra FB23.

## Cái giá

- Mỗi lượt FB23 chậm thêm 2 giây (441: khoảng 400 lượt / ngày, khoảng 13 phút / ngày).
- Lượt mẫu: node `send_message` của workflow 327 bật ảnh kiểu cũ lúc lỗi, nên mỗi lượt thêm một PNG khoảng 480 KB trên máy khách (thư mục `block-screenshots`
  không được dọn), một dòng `auto_campaign_run_events` và dòng "📸 Ảnh chụp màn hình trạng thái trình duyệt" trong tiến trình khách thấy. 441 khoảng 40 lượt / ngày.

## Kiểm

- `CHROMIUM_PATH=<Chrome> CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/engine-v2-facebook/v709-smoke.cjs`: PG17 (kiểm trước, apply, chạy lại bị từ chối,
  gỡ, apply lại) + Chromium chạy nguyên code block cũ / mới trên hộp thư giả (gửi được y hệt; không thấy: cùng câu, thêm số; lệch dấu, chứa tên, emoji có
  ký tự biến thể, kết quả chậm, vòng tải, nhãn chung, lượt mẫu, lượt kế tiếp tự xoá ô tìm kiếm, bị ngắt khi chờ).
- `FB_DESKTOP_ONLY=V709 … desktop-fb-smoke.cjs`: bộ lập lịch Desktop thật: bản trước / sau (không mẫu / mẫu) đều FB23, cùng pha, cùng dòng lịch sử, data
  "hoàn thành", không dừng chiến dịch; chỉ lượt mẫu có mã ảnh lỗi.

## Sau khi apply

- Đọc kết quả (chỉ đọc): `scripts/engine-v2-facebook/v709-search-check-report.sql` (nhóm `khong_ket_qua`, `hien_cham`, `lech_ten`, `chua_ten`,
  `co_ket_qua_khac`, kèm lượt mẫu có mã ảnh để xin ảnh bằng `aka_agent_desktop_diagnostic_request_v1`).
- Đủ số liệu và ảnh thì tắt lấy mẫu bằng migration nhỏ (hoặc gỡ cả V709 bằng `migrations/rollback_v709_engine_facebook_page_inbox_search_check.sql`).
