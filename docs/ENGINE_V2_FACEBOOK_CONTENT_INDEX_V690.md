# Facebook: lấy câu nội dung hỏng vì mạng làm đóng data chưa gửi (V690 + bản Desktop, 30/11/2026)

Trạng thái: **V690 đã apply akachat 11:44:37 VN 30/11/2026** theo yêu cầu ("Apply ngay"; sổ `20261130044437`, md5 sổ = file `d7fa7511…`, không apply lại; [biên nhận](../migrations/snapshots/engine-facebook-content-index-v690/apply-receipt.json)). Code ở nhánh `claude/fb-content-index-network`, chưa merge, Desktop chưa build. Anh yêu cầu 30/11 ("Sửa tiếp", sau V689).

## Nguyên nhân

Nội dung có từ 2 mẫu thì mỗi data gọi `aka_agent_engine_take_content_index_v1` để biết dùng mẫu nào. Lời gọi hỏng vì mạng (`TypeError: fetch failed`) thì block ném lỗi, engine ra SYS99 và đóng data dù chưa gửi.

35 kết quả từ 18 tới 30/11 (chỉ đọc), cả 35 đều là `fetch failed`:

| Thao tác | Số | Pha hôm nay | Vì sao |
|---|---|---|---|
| Đăng nhóm (bước gõ nội dung) | 13 | trước lúc gửi | luật bắt-tất-cả → SYS99 |
| Nhắn khách inbox Page | 22 | đang gửi, "không rõ đã gửi" | mốc gửi (bước 20, mức 1) ghi dấu trước cả block, mà block lấy câu ở giữa |

Block 2885 lấy câu sau khi mở đúng hội thoại và **trước khi gõ chữ nào**, nên cả 22 lượt chắc chắn chưa gửi.

## Sửa

| Chỗ | Đổi |
|---|---|
| V690 (dữ liệu DB, mọi bản app, ngay) | 11 luật: câu đó, trước lúc gửi → NET01 (data về hàng đợi, khoá 5 phút, không tính lượt, 4 lần liền mới dừng) |
| V690, block `[engine] fb_send_page_inbox_message` (2885, md5 `d7657b8e…` → `060031f3…`) | bắt riêng lỗi này, trả `actionResult` NET01 `not_committed` (chưa gửi) nên data về hàng đợi; lỗi khác ném như cũ; bộ cũ 2679 không đổi |
| Desktop (bản build sau) | `campaignScheduler.ts`: lời gọi hỏng (mạng, đứt giữa chừng, phiên vừa hết hạn, DB quá giờ) thì lấy lại sau 1 và 3 giây rồi mới báo lỗi; DB trả lời từ chối (`ContentIndexRefusedError`) thì không lấy lại |

Không có câu mới cho khách. Lấy lại sau khi DB đã ghi mà mất câu trả lời chỉ lệch một mẫu xoay vòng, không gửi trùng.

Không đổi: nhắn bạn bè / theo UID (block trả dòng có sẵn mã nên luật không bắt; chưa gặp lượt nào, bản Desktop mới có lấy lại), mất quyền lượt (`Không lấy được nội dung xoay vòng: ownership_lost` / `run_closed`, 3 lượt), dòng không gắn thao tác (Tìm data), các block mức 1 khác (đăng Page 2878 / 2881, chia sẻ 2853: chưa gặp lượt nào, bản Desktop mới có lấy lại). Thoát app đúng lúc đang lấy lại câu ở inbox Page vẫn là SYS02 (đóng data) như mọi lần ngắt giữa block này.

## Kiểm

- `CHROMIUM_PATH=<Chrome> CHAT_REPO=… LC_ALL=C node scripts/engine-v2-facebook/content-index-v690-smoke.cjs [kết quả thật ngoài repo]`: 8 nhóm (bản sao danh mục production, nguyên code block trên hộp thư Page giả, phát lại 35 kết quả thật).
- `FB_DESKTOP_ONLY=V690 … desktop-fb-smoke.cjs`: 15 ca bộ lập lịch Desktop thật (đăng nhóm, trang cá nhân, newsfeed, inbox Page trước / sau, đăng xong mới hỏng ở câu bình luận, thoát app, mất câu trả lời, các dạng lỗi mạng, DB từ chối), không gửi trùng; cả bài 106/106. Trên bản app chưa cập nhật: 3 ca inbox Page đạt, đăng nhóm cũng ra NET01 (chỉ khác số lần lấy lại). Thư viện `supabase-js` thật với máy chủ lỗi 15 kiểu: không kết nối được hoặc đứt trước khi có câu trả lời luôn ra `TypeError: fetch failed`; đứt giữa câu trả lời ra `terminated` (app mới lấy lại, luật DB không bắt).
- Zalo dùng chung lời gọi này nhưng lõi đã coi là mất kết nối DB (`preparationFailure` → `db_unavailable`), không đổi.
- `v591-smoke` 12/12, `block-read-v689-smoke`, `scenarios.cjs --seeds 4 --interrupt 0.06 --pages 2 --crash 0.05 --dbchaos 0.03` 0 vi phạm, hai typecheck sạch.

## Apply / gỡ

`migrations/migration_v690_engine_facebook_content_index.sql` (sinh bằng `node scripts/build-v690-sql.cjs`), chỉ dữ liệu nên PostgREST không nạp lại schema. Gỡ: `migrations/rollback_v690_engine_facebook_content_index.sql`.
