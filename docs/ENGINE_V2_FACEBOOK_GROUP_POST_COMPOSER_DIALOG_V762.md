# V762: đăng bài nhóm, bấm ô "Bạn viết gì đi" mà khung viết bài không mở

Trạng thái: **đã apply akachat 10:54:50 VN 12/12/2026** theo yêu cầu ("apply bây giờ luôn"; sổ `20261212035449`, md5 sổ = tệp, không apply lại; [biên nhận](../migrations/snapshots/engine-facebook-v762/apply-receipt.json)); đã merge `dev_3` qua [PR #984](https://github.com/aligoinc/akaAgent/pull/984) 12/12/2026 theo yêu cầu ("merge đi"). Đổi dữ liệu (code block 2844, md5 đã duyệt của danh mục bước 1, một dấu hiệu trong `facebook.error_signs`, mã FB59, một dòng chính sách) và hai hàm `aka_agent_engine_report_v1`, `aka_agent_engine_wait_note`. Thay hàm nên PostgREST nạp lại schema (lúc apply mất 6,7 giây); gỡ cũng vậy. Không cần build Desktop hay deploy Fly.

## Lỗi

App bấm được ô đăng bài của nhóm, chờ đủ 20 giây, khung viết bài không hiện. Block báo chung mã FB40 "Không thấy ô đăng bài trong nhóm" (hoặc FB11 khi trang có nút "Tham gia nhóm"): data bị đóng, không cộng chuỗi, chiến dịch chạy hết danh sách mà không đăng được bài nào.

Đo chỉ đọc 28/11 – 12/12/2026, engine v2:
- 3.984 lượt FB40 kiểu này, cộng 9.509 lượt cùng kiểu ra FB11.
- 87% số lượt FB40 (3.486) là 35 tài khoản / 14 tổ chức, trên 452 tài khoản có đăng nhóm. Cả đợt hỏng của 35 tài khoản đó có 12.421 lượt mở nhóm (tính cả FB11), không lượt nào mở được khung; kéo dài trung vị 77 giờ, dài nhất 324 giờ.
- 13% còn lại là lượt lẻ: 112 lần chỉ hỏng đúng một nhóm, phần lớn nhóm kế tiếp đăng được ngay.
- Không phải hiện chậm: lúc đăng được, khung hiện trong khoảng 1 giây sau 5 giây chờ ở khoảng 95% lượt.

## Nguyên nhân: ở phía nick Facebook, chưa biết vì sao Facebook làm vậy

**Ca phân biệt (12/12/2026, đọc dữ liệu cũ):** nick "Tuấn Anh" của nhân viên 1896 đăng được 230 bài ở tài khoản 13310, từ 22:29 02/12 khung không tải được nữa. Khách xoá rồi thêm lại đúng nick đó thành tài khoản 13782 (18:21 03/12): vùng dữ liệu trình duyệt mới, đăng nhập mới, cùng chiến dịch 66063 và cùng Page. Lượt đầu tiên lúc 20:35 vẫn hỏng, 178 lượt sau đó không đăng được bài nào. Cùng máy, trong 2,5 giờ đó các tài khoản khác của nhân viên này đăng được 67 bài. Vậy không phải dữ liệu trình duyệt trong app bị hỏng, và xoá rồi thêm lại nick không chữa được. Tới 09:45 08/12 khung mới tải lại được, rồi Facebook báo giới hạn tần suất (FB02). Đây là một ca, chưa có ca thứ hai.

**Cập nhật 12/12/2026, sau khi apply:** 3 bộ ảnh + DOM chụp đúng lúc lỗi của tài khoản 4030 (yêu cầu chẩn đoán 108, 3 nhóm khác nhau) giống hệt nhau. Khung "Tạo bài viết" **có mở** nhưng bên trong đứng ở "Đang tải..." (`role=status`, `data-visualcompletion=loading-state`) sau 20 giây, không hiện ô viết bài. Trang không có câu hạn chế hay báo lỗi nào. Mở lại app không hết: 34 trên 38 tài khoản hỏng từ 20 lượt liền đã mở lại app giữa chừng mà vẫn hỏng, không tài khoản nào trong số đó tự hết tới 12/12. Phần dưới viết trước khi có các ảnh này.

Lỗi đi theo tài khoản, không theo nhóm: cùng nhân viên, cùng lúc, tài khoản khác thường vẫn đăng được. Chưa có ảnh hay DOM nào chụp đúng lúc khung không mở, vì block trả kết quả không kèm `ok: false`.

Đã xem 4 bộ ảnh + DOM chụp sát lúc hỏng (yêu cầu chẩn đoán 104–106):
- 12500, 12503, 13782: câu đỏ giới hạn tần suất (FB02).
- 4030: bài cuối treo "Đang đăng", trang không có câu hạn chế nào.

Giới hạn tần suất không đủ giải thích: 1.097 lần FB02 có lượt kế tiếp trong 48 giờ, chỉ 12 lần khung không mở.

Còn hai khả năng: Facebook không cho tài khoản mở khung, hoặc dữ liệu trình duyệt của riêng tài khoản trong app bị hỏng. Cách phân biệt: cùng nick, bấm "Bạn viết gì đi" trong tab của app và trong Chrome thường. (Đã loại khả năng thứ hai bằng ca nick "Tuấn Anh" ở trên.)

## Quyết định

Anh chốt 12/12/2026:
- **Câu từng nhóm:** "Facebook không mở khung viết bài, chưa đăng bài, sẽ thử lại sau (FB59)".
- **Câu ghi chú lúc nghỉ:** "⏳ Facebook không mở khung viết bài cho tài khoản này ở nhiều nhóm liên tiếp. Lỗi ở tài khoản Facebook, không phải do nhóm hay nội dung bài. Tạm nghỉ đăng nhóm, chạy tiếp lúc 18:30 12/12 (FB59). Mở tab trình duyệt của tài khoản, vào nhóm và bấm thử ô viết bài." Câu nói rõ lỗi từ đâu theo yêu cầu của anh; không ghi "Facebook hạn chế" vì chưa có bằng chứng.
- **Giữ nguyên hai câu trên** sau khi xem ảnh (khung có mở nhưng đứng ở "Đang tải..."): không đổi "không mở" thành "không tải được".
- **Xử lý:** data về hàng đợi, không tính lượt. Hỏng lẻ thì chạy tiếp. Hỏng 4 nhóm liền thì tài khoản nghỉ đăng nhóm 3 giờ, hết giờ tự thử lại 1 nhóm: được thì chạy tiếp bình thường, vẫn hỏng thì nghỉ thêm 3 giờ. Không dừng chiến dịch.
- **Không bấm lại ngay trong nhóm đó:** với 35 tài khoản hỏng hẳn, mở lại hơn 12.000 lần cũng không được.

Vì sao nghỉ chứ không dừng (phát lại 14 ngày, 131.515 bài đăng được, hôm nay 13.493 lượt hỏng):

| Cách | Lần dừng chiến dịch | Dừng oan (đăng lại được trong 24 giờ) | Lượt hỏng còn lại | Bài bị lùi |
|---|---|---|---|---|
| 4 liền thì dừng | 110 | 42 | 3.840 | 0 |
| 8 liền thì dừng | 67 | 15 | 5.827 | 0 |
| **4 liền thì nghỉ 3 giờ** | 0 | 0 | 5.146 | 126 |
| 4 liền thì nghỉ 24 giờ | 0 | 0 | 3.706 | 519 |

Mã lỗi khác cộng chuỗi (ví dụ FB48) vẫn dừng chiến dịch khi đủ 4 data liền như trước, và chuỗi đó nay tính cả lượt FB59: phát lại có 23 lần trong 14 ngày.

## Sửa

Block 2844, chỉ khi đăng nhóm (`composerActionCode = fb_post_group`) và đã bấm ô đăng bài (`stage = composer_dialog`):
- Trả câu mới. `errorCode` của block vẫn là FB40; dấu hiệu mới ở `facebook.error_signs` đổi câu đó thành FB59. Dấu hiệu trên trang được xét trước, nên trang có "Tham gia nhóm" vẫn ra FB11 và "Bạn hiện không xem được nội dung này" vẫn ra FB14.
- Kèm `ok: false` khi vẫn ở trang nhóm, để engine chụp ảnh + DOM (cả lượt ra FB11 ở bước này). Trang đã chuyển sang xác minh / đăng nhập thì không kèm, để Desktop ra FB04 / FB43 theo trang (V607).
- Nhóm không có ô đăng bài (`composer_button`) vẫn FB40. Đăng trang cá nhân (workflow 328) dùng chung block nhưng không đổi. Block bộ cũ 27 không đổi.

Nghỉ 3 giờ:
- Chính sách FB59 ở đăng nhóm khai `streak_threshold = 4`, `campaign_effect = 'hold'`, `campaign_hold_minutes = 180`. Trước V762 chưa dòng nào dùng ba cột này cùng nhau.
- `aka_agent_engine_report_v1`: gặp chính sách như vậy mà đủ ngưỡng thì khoá thao tác vừa hỏng của tài khoản trong số phút đó rồi kết thúc lượt, đúng cách NET01 đang làm. Khoá đang có mà dài hơn thì giữ nguyên. Mọi mã khác đi đường cũ.
- Bước nhận lượt có sẵn thấy khoá thì ghi câu chờ cho mọi chiến dịch đăng nhóm của tài khoản và tự chạy tiếp khi hết giờ. Chuỗi lỗi chỉ về 0 khi đăng được bài, nên sau khi nghỉ chỉ thử đúng 1 nhóm.
- `aka_agent_engine_wait_note`: riêng FB59 lấy câu nghỉ ở `auto_error.noti_campaign` và nối bước tiếp theo; mã khác giữ nguyên.
- Khách muốn chạy ngay thì bấm "Chạy lại ngay" ở tab Hành động của chiến dịch.

Lượt đang mở lúc apply giữ danh sách dấu hiệu cũ nên vẫn ra FB40 như trước, tới lượt sau mới ra FB59. Một lượt có thể kéo dài nhiều giờ: lúc apply chỉ tài khoản 4030 đang như vậy (lượt mở từ 04:55, còn 498 nhóm). Tạm dừng rồi chạy lại chiến dịch thì mở lượt mới.

- Sinh: `node scripts/build-v762-sql.cjs` (`--check` so tệp). Nguồn kiểm: `scripts/fixtures/engine-v2-facebook/v762-live-20261212.json`, đọc production 12/12.
- md5: block 2844 `046052b2…` → `648b0eca…`; `report_v1` `b480c9e4…` (sau V764) → `f20f38a6…`; `wait_note` `17e1824c…` → `1393f406…`. Bản khác thay `report_v1` về sau dựng từ `require('./build-v762-sql.cjs').REPORT.newDef`.
- Gỡ: `migrations/rollback_v762_engine_facebook_group_post_composer_dialog.sql`. Mã FB59 và chính sách chỉ bị tắt, không xoá; tài khoản đang nghỉ vẫn nghỉ tới hết giờ.

## Còn lại

- 9.509 lượt ra FB11 giữ nguyên: data vẫn bị đóng. Các lượt này không cộng cũng không xoá chuỗi, nên tài khoản hỏng vẫn nghỉ khi đủ 4 lượt FB59.
- FB59 không nằm trong `knownCodes` của `engine.error_watch`, nên bộ kiểm lỗi sẽ tự mở ca và xin ảnh. Đó là ảnh cần để biết nguyên nhân.

## Kiểm

Chạy 12/12/2026, đều đạt. Cần `LC_ALL=C CHAT_REPO=<akaAgentChatApi> CHROMIUM_PATH=<Chrome>`.

- `node scripts/engine-v2-facebook/v762-smoke.cjs`: 29 nhóm. Chạy nguyên code block trong sandbox và trong Chromium; chạy nguyên migration và bản gỡ trên PostgreSQL 17 có đúng hai thân hàm production, rồi chạy thật: hỏng 3 nhóm vẫn chạy tiếp, nhóm thứ 4 thì nghỉ 3 giờ, hết giờ thử 1 nhóm, được thì chạy tiếp, khoá dài hơn thì giữ, FB57 đủ 4 lần vẫn dừng như cũ. `V762_OLD_CODE=1` (đối chứng trên code đang chạy) hỏng đúng như mong đợi.
- `node scripts/engine-v2-facebook/desktop-fb-smoke.cjs`: 143 ca trên bộ lập lịch Desktop thật, 10 ca của V762 (`FB_DESKTOP_ONLY=V762`).
- `v711-smoke`, `v616-smoke`, `v617-smoke`, `error-signs-smoke`, `scenarios.cjs --seeds 3 --interrupt 0.05 --pages 2` (0 vi phạm), `campaign-outcome-engine-v764-smoke` (11 nhóm).
- Zalo dùng chung hàm báo kết quả: bộ kịch bản sự cố không có và có `SCENARIO_V762=1` ra cùng kết quả (804 lượt, 3.786 lần gửi, 0 vi phạm mới).
- Code mới chạy trên 4 DOM Facebook thật của khách: khung mở thì như cũ; bỏ khung khỏi trang thì ra FB59 (4030, 13782); trang có "Tham gia nhóm" vẫn FB11 (12500, 12503).

- Thay thêm bốn hàm nhận lượt, báo kết quả, ghi dấu, nhả lượt bằng đúng thân production 12/12 rồi chạy lại các ca nghỉ 3 giờ: đạt (bản thử tạm, không vào repo).
- Dữ liệu 14 ngày ghép được nhóm: không nhóm nào lần nào cũng hỏng ở tài khoản còn đăng được, nên data về hàng đợi không làm tài khoản khoẻ nghỉ lặp lại.

Chưa thử: app thật với Facebook thật.
