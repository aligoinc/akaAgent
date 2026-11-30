# V688: comment seeding comment đúng bài đã chọn (câu 17364 của bộ kiểm lỗi)

Trạng thái 30/11/2026: nhánh `claude/fb-error-17364-seeding-post-id`, [PR #852](https://github.com/aligoinc/akaAgent/pull/852) vào `dev_3` (chưa merge); **đã apply akachat
11:27:57 VN 30/11 theo yêu cầu ("PR rồi apply"; sổ `20261130042756`, không apply lại; [biên nhận](../migrations/snapshots/engine-facebook-v688/apply-receipt.json))**. Chỉ dữ liệu: block
"[engine] fb_comment_at_position" (2851) + md5 đã duyệt của danh mục bước 6. Bộ cũ (block 34) và vòng comment của đăng nhóm không đổi. Không cần build app.

## Lỗi

- Block 2859 (chọn bài) đếm theo khung bài; block 2851 bấm "ô bình luận thứ N" của cả trang. Khung bài nào cũng có trên trang nhưng bài lướt qua nhanh
  chưa hiện nội dung nên chưa có ô, hai cách đếm lệch nhau.
- Hệ quả: N lớn hơn số ô thì FB41 "không thấy ô bình luận"; còn lại thì comment rơi vào bài khác mà vẫn ghi "thành công".
- Đo chỉ đọc production 26–30/11 (1.106 lượt, 2.106 comment được, 261 FB41): so mã bài đã chọn (`commentIterations[].postUrl`) với mã bài trong
  `commentUrl`, 999 comment so được, **210 rơi vào bài khác** (tổ chức 812: 169/235; 2028: 8/10; 1418: 16/38); 137 trong số đó là bài bộ lọc đã loại.
  FB41: 205 không có ô thứ N, 56 đã bấm ô mà hộp thoại không có ô nhập (chưa rõ, không thuộc bản này).
- Có từ trước engine: bộ cũ 12–22/10 sai 1.935/7.833, "không thấy ô" 18%. Theo tài khoản / trang, không theo bản app.
- 29/11 17,7% không phải tăng mới: chiến dịch 60849 hỏng 65% (28/11) và 60% (29/11); 28/11 chiến dịch 53213 (379 được / 1 hỏng) kéo tỉ lệ xuống.
- Ca này không bao giờ có ảnh: block tự bắt lỗi, trả `commentFailed` mà không `ok: false`, `afterNode` chỉ chụp khi block lỗi.

## Sửa (chỉ nhánh comment seeding, lượt có link bài mang mã bài)

1. Cuộn tới đúng khung bài đã chọn (cùng danh sách khung bài block 2859 đếm), chờ ô hiện (tối đa ~3,6 giây), bấm ô **trong khung đó**.
2. Chỉ gõ khi đủ ba điều: link trang **đổi trong cú bấm** sang đúng mã bài đã chọn; hộp thoại đã đổi sang bài mới (như đăng nhóm, V572); chữ bài trên trang
   nhóm khớp chữ trong hộp thoại (một bên không có chữ thì bỏ qua điều này).
3. Không đủ thì mở thẳng link bài đã chọn, trang đang ở đúng mã bài và có ô nhập mới comment.
4. Không ra đúng bài: FB41 như hôm nay, không gõ, không có câu mới cho khách. Link ra trang xác minh / đăng nhập: trả FB04 / FB43 chưa gửi (như block 2859,
   2869), các bài sau của data bỏ qua.
5. Bài chọn không có link (tổ chức 328), link chờ duyệt, vòng comment của đăng nhóm: y như trước.

Kết quả bước thêm `commentPostId` (mã bài) và `commentTarget` (`feed` = bấm trên trang nhóm, `link` = mở thẳng link, rỗng = đường cũ) để theo dõi.

## Kiểm

- `CHROMIUM_PATH=<Chrome> CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/engine-v2-facebook/v688-smoke.cjs` 28/28: code block thật trên trang giả
  (19 ca Chromium, 3 ca giữ nguyên) và PG17; `--live` in kết quả bản đang chạy (sai 14 ca). Bỏ từng chỗ kiểm (mã bài, chờ hộp thoại, so chữ, mã bài
  của link) thì bài kiểm hỏng đúng ca.
- `V572_CODE=v688 … v572-smoke.cjs` 13/13: mọi ca đăng nhóm của V572 chạy trên code V688; `v572-smoke.cjs` 17/17.
- `FB_DESKTOP_ONLY=V688 … desktop-fb-smoke.cjs` 3 ca (FB04 chưa gửi, data đã comment không chạy lại, FB41 như hôm nay); cả bài 86/86.
- Facebook thật (Cốc Cốc, tài khoản thử, 30/11, chỉ bấm mở bài, không gõ / gửi): 44 lần bấm bài khác ở 4 nhóm, link trang luôn đổi sau 0–6 ms, hộp thoại đổi
  sau 0,15–0,9 giây và luôn khớp bài đã bấm; code mở bài của bản này 25/25 lần mở đúng bài ngay trên trang nhóm (11 lần code nguyên văn, 14 lần bản rút gọn
  cùng các bước kiểm), 3 lần đưa sai mã đều từ chối; bài chưa có ô thì cuộn tới là hiện sau ~0,3 giây, cả khi hộp thoại đang mở; mở thẳng link 3/3 đúng bài.
- Comment thật (Cốc Cốc, tài khoản thử, "Nhóm private 1", 30/11, anh cho phép "Gửi comment thử"): chạy nguyên code block V688 (bỏ nhánh đăng nhóm, gõ / dán /
  Enter chép từ `pageController`), gửi 5 comment chữ: 4 từ trang nhóm (vị trí 4, 6, 1, 8, hộp thoại bài trước còn mở), 1 qua link bài. Mở lại từng bài bằng trang tải
  mới: 5/5 nằm đúng bài đã chọn. `commentTarget` = `feed` (đọc được ở 3 trong 4 lần: lần đầu cách thử tự báo giới hạn tần suất vì thẻ mã nạp vào trang chứa sẵn
  câu đó) và `link`.
- Chưa thử: chạy trong app (cửa sổ chạy ngầm, Chromium 130), comment kèm ảnh, tài khoản của khách.

## Đưa lên, theo dõi, gỡ

- Apply `migrations/migration_v688_engine_facebook_comment_seeding_post.sql` (sinh bằng `node scripts/build-v688-sql.cjs`; md5 block `16e51c5d…` →
  `32b177e7…`). Desktop đọc block mỗi lượt; tới khi nạp lại danh mục bước (≤ 10 phút) bước comment chạy ở mức cam kết 1.
- Sau 1 ngày so lại: `commentIterations[].postUrl` với `commentPostId` / `commentUrl` theo tổ chức, tỉ lệ FB41, tỉ lệ `commentTarget = 'link'`. Mong đợi: sai bài
  về khoảng 1%, FB41 loại "không có ô thứ N" giảm mạnh.
- Gỡ: `migrations/rollback_v688_engine_facebook_comment_seeding_post.sql`, có hiệu lực ngay.
