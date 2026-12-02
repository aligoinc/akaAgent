# Facebook: "Block không tìm thấy" làm đóng data chưa chạy (V689 + bản Desktop, 30/11/2026)

Trạng thái: **V689 đã apply akachat 10:46:18 VN 30/11/2026** theo yêu cầu ("Apply ngay"; sổ `20261130034616`, md5 sổ = file `cdfa1621…`, không apply lại; [biên nhận](../migrations/snapshots/engine-facebook-block-read-v689/apply-receipt.json)). Code ở nhánh `claude/fb-block-read-retry`, đã merge `dev_3` qua [#850](https://github.com/aligoinc/akaAgent/pull/850) ngày 30/11 theo yêu cầu ("Mở PR và merge"), Desktop chưa build. Anh yêu cầu 30/11 ("xử lý cái block ko tìm thấy trước đi").

## Nguyên nhân

Mỗi data Facebook, `WorkflowEngineV2.loadBlocks` đọc từng block của workflow (đăng nhóm: 32 yêu cầu). Yêu cầu nào hỏng (mạng, quá 3 giây) thì `blockRepository.getBlock` trả `null` như không có block; workflow vẫn chạy tới bước đó rồi báo `Block không tìm thấy: blockId=…`. Engine xếp lỗi chung SYS99: data đóng "hoàn thành" dù chưa chạy, cộng chuỗi lỗi, 4 lần liền thì dừng chiến dịch.

87 kết quả / 86 lượt data trong 14 ngày tới 30/11 (66 chiến dịch, 29 nhân viên; chỉ đọc): 74 khi data chưa làm gì, trong đó 70 bị đóng "hoàn thành"; 12 khi data đã đăng / tham gia nhóm xong (thiếu block lấy link, đọc danh tính…); 1 lúc đang gửi. V689 đưa về NET01 66 trong 74 kết quả chưa làm gì và cả 12 kết quả đã xong; 8 còn lại (7 dòng block trả sẵn mã, 1 dòng Tìm data) giữ như cũ tới bản Desktop mới.

Phía máy chủ không hỏng (`edge_logs`, `/rest/v1/auto_blocks`): 29/11 có 317.586 lượt đọc, mọi lượt 200 trừ một 401 lúc 16:18 VN không trùng lượt lỗi nào, trong khi app ghi 11 kết quả lỗi; 27/11 không lượt nào trả lỗi. Vậy yêu cầu không tới hoặc câu trả lời không về được máy khách: lỗi mạng đường truyền.

## Sửa

| Chỗ | Đổi |
|---|---|
| V689 (dữ liệu DB, mọi bản app, ngay) | 11 luật: câu đó, trước lúc gửi, thao tác Facebook có NET01 riêng (V659) → NET01: data về hàng đợi, khoá 5 phút, không tính lượt, 4 lần liền mới dừng |
| Desktop (bản build sau) | `getBlock(id, { throwOnError })`; đọc hỏng thì đọc lại sau 1 và 3 giây; engine đặt `requireBlocks` nên vẫn hỏng thì báo NET01 **trước khi chạy bước nào** (`__blocks`), không còn đăng xong mới thiếu block; thoát app / tạm dừng giữa lúc chờ → RUN01. Block thật sự không có trong DB: câu `Block không tồn tại…`, vẫn SYS99 |

Không có câu mới cho khách. Bộ cũ, quét data, trình sửa workflow không đặt `requireBlocks`: có đọc lại block hỏng đầu tiên, còn lại như cũ.

Data đã đăng rồi mới thiếu block (app chưa cập nhật): `report_v1` không trả về hàng đợi (`no_requeue_after_delivery`), data đóng như trước, chỉ bỏ dòng "Có lỗi xảy ra (SYS99)", khoá 5 phút. Tham gia nhóm thì data chạy lại; danh mục bước V560 ghi thao tác này "làm lại vô hại".

Giữ SYS99: dòng không gắn thao tác (Tìm data; NET01 chung không có ngưỡng, block bị xoá thật sẽ chạy lại mãi), dòng block trả sẵn mã `err_undefined` ("Lỗi tham gia group …: Block không tìm thấy", 7 dòng; bản Desktop mới không còn), đang gửi. Cùng kiểu lỗi đọc DB, chưa sửa: `aka_agent_engine_take_content_index_v1: TypeError: fetch failed`, `Failed to list campaign input data: TypeError: fetch failed`.

## Kiểm

- `CHAT_REPO=… LC_ALL=C node scripts/engine-v2-facebook/block-read-v689-smoke.cjs [tín hiệu thật ngoài repo]`: 11 nhóm (bản sao danh mục production, bộ chạy workflow thật); phát lại 87 kết quả thật: chỉ đổi sang NET01 ở pha chưa gửi.
- `FB_DESKTOP_ONLY=V689 … desktop-fb-smoke.cjs`: bộ lập lịch Desktop thật, app mới và app chưa cập nhật, không đăng lại; cả bài 86/86.
- `scenarios.cjs --seeds 4 --interrupt 0.06 --pages 2 --crash 0.05 --dbchaos 0.03`: 0 vi phạm. Hai typecheck sạch.

## Apply / gỡ

`migrations/migration_v689_engine_facebook_block_read.sql` (sinh bằng `node scripts/build-v689-sql.cjs`), chỉ dữ liệu nên PostgREST không nạp lại schema. Gỡ: `migrations/rollback_v689_engine_facebook_block_read.sql`.
