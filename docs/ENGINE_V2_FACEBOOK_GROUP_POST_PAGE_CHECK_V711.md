# V711: đăng bài nhóm chỉ mở ô đăng bài khi đang ở trang nhóm

Trạng thái: **đã apply akachat 14:54:34 VN 03/12/2026** theo yêu cầu ("Apply V711"; sổ `20261203075434`, md5 sổ = file `c5c53fd5…`, không apply lại; [biên nhận](../migrations/snapshots/engine-facebook-v711/apply-receipt.json)). Chỉ đổi dữ liệu: code block 2844, md5 đã duyệt của danh mục bước 1, thêm mã FB57 và một dòng chính sách. Không cần build Desktop hay deploy Fly.

## Lỗi

Lượt 8037338 (02/12/2026, tài khoản 3245, chiến dịch 65664):

1. Mở nhóm thì Facebook chuyển sang trang cảnh báo bảo mật `/hacked-protection/details/`.
2. Bước đóng hộp thoại bấm "Đóng".
3. Block mở ô đăng bài (`[engine] fb_open_composer`, 2844) bấm ô đăng bài của trang đang hiện, nên bài lên trang cá nhân.
4. Dòng lịch sử vẫn ghi "Đăng bài thành công vào <tên nhóm>".

Bộ cũ cũng bị: tài khoản 10729, chiến dịch 66211.

Tần suất: khoảng 1 trên 6.590 bài mỗi ngày. Trang cảnh báo chỉ hiện một lần; các bài sau của tài khoản 3245 vẫn đăng đúng nhóm.

## Quyết định

Anh chốt 03/12/2026 qua hộp chọn:
- **Xử lý data:** như FB49 (data về hàng đợi, không tính lượt, cộng chuỗi data lỗi; 4 data liền thì tạm dừng chiến dịch).
- **Mã và câu cho khách:** mã mới FB57, câu "Không mở được trang nhóm, chưa đăng bài", bước tiếp theo "Mở tab trình duyệt của tài khoản để kiểm tra.".
- **Phạm vi:** chỉ engine. Block bộ cũ 27 giữ nguyên.

## Sửa

Block 2844, chỉ khi đăng nhóm (`composerActionCode = fb_post_group`), chạy trước khi tìm ô đăng bài:
- Đọc địa chỉ trang (`page.getURL()`), chờ tối đa 10 giây cho tới khi đó là trang nhóm. "Trang nhóm" nghĩa là `facebook.com/groups/<nhóm>`, trừ `/groups/feed`, `/groups/discover`, `/groups/joins`, `/groups/search`, `/groups/create`, `/groups/notifications`, `/groups/your_groups`, `/groups/requests`.
- Không so mã nhóm với nhóm đích. Lý do: Facebook đổi giữa tên nhóm và mã số nhóm (1 ngày có 447 bài như vậy). Ngoài ra trong 1 ngày đo, chưa lần nào bài rơi vào một nhóm có mã số khác nhóm đích.
- Không phải trang nhóm thì trả `actionResult` mã `err_fb_group_page_not_opened` (FB57), `operationState: 'not_committed'`, không bấm gì. Đường dẫn trang (không kèm tham số) lưu ở `data.currentPath`.
- Trang xác minh / đăng nhập: block trả mã ở pha trước lúc gửi, nên Desktop vẫn đổi thành FB04 / FB43 theo trang (V607).

Đăng trang cá nhân (workflow 328) dùng chung block nhưng không đổi.

Mã FB57 có chính sách riêng ở `fb_post_group`, bằng đúng chính sách gộp của FB49. Lớp lỗi là `transient`.

- Sinh: `node scripts/build-v711-sql.cjs`. Nguồn kiểm: `scripts/fixtures/engine-v2-facebook/v711-live-20261203.json`, đọc production 03/12.
- md5 code block: `62b842acb7b45fdf4aad976775db3c56` → `046052b2cba1559bdd0020f52e306af4`.
- Gỡ: `migrations/rollback_v711_engine_facebook_group_post_page_check.sql`. Mã FB57 và chính sách chỉ bị tắt, không xoá. Sau khi gỡ thì không apply lại nguyên văn được, vì mã FB57 vẫn còn trong bảng.

## Kiểm

`CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/engine-v2-facebook/v711-smoke.cjs`: 14 nhóm đạt.

1. **Code block 2844** chạy trong sandbox như BlockExecutor, so bản đang chạy với V711:
   - Trang nhóm ngay (số, tên, có tham số, `web.` / `m.`): giống hệt bản đang chạy.
   - Trang chủ rồi mới tới trang nhóm: chờ rồi đăng.
   - Trang cảnh báo bảo mật: bản đang chạy bấm ô đăng bài, V711 trả FB57 và không bấm gì.
   - Trang chủ, trang cá nhân, xác minh, đăng nhập, `/groups/feed`, trang lạ, địa chỉ rỗng: FB57.
   - Đăng trang cá nhân: không đổi.
   - Trang nhóm mà không thấy ô đăng bài: vẫn FB40.
2. **SQL trên PG17:** preflight, apply chỉ đổi đúng các dòng, FB57 bằng FB49 ở cả ba pha, tín hiệu ra FB57, không apply lại được, gỡ về bản trước.

`FB_DESKTOP_ONLY=V711 node scripts/engine-v2-facebook/desktop-fb-smoke.cjs`: 4 ca, đúng code V711 chạy qua bộ lập lịch Desktop thật.
- Trang nhóm: đăng thành công.
- Trang cảnh báo: dòng "thất bại" có FB57, data về hàng đợi, không tính lượt, chuỗi lỗi 1. Bản đang chạy thì đăng.
- 4 data liền: tạm dừng chiến dịch, ghi chú có câu FB57 và bước tiếp theo.
- Trang xác minh / đăng nhập: FB04 / FB43.

Cả bài Desktop đạt 123/123.

Chạy hàm kiểm trang của V711 trên địa chỉ trang lúc mở nhóm của 7.115 lượt đăng nhóm thật trong 1 ngày (tới 03/12):
- 7.107 lượt qua kiểm.
- 8 lượt không qua:
  - 1 là trang cảnh báo bảo mật;
  - 1 không có địa chỉ;
  - 6 lượt lúc mở nhóm ghi trang chủ nhưng bài vẫn lên đúng nhóm.
- Với 6 lượt đó, V711 đọc lại địa chỉ ngay trước khi mở ô đăng bài và chờ thêm tối đa 10 giây. Nếu vẫn không phải trang nhóm thì data về hàng đợi chạy lại, không mất.

Chưa thử: chạy trong app thật trên Facebook.
