# V710: comment "bài của mình" chỉ khi xác định chính xác bài vừa đăng

Trạng thái: **đã apply akachat 11:42:50 VN 03/12/2026** theo yêu cầu ("Apply ngay"; sổ `20261203044250`, md5 sổ = file `e65162a0…`, không apply lại; [biên nhận](../migrations/snapshots/engine-facebook-v710/apply-receipt.json)). Chỉ đổi dữ liệu (code block 2851 và md5 đã duyệt của danh mục bước 6). Không cần build Desktop hay deploy Fly. Mọi máy chạy engine Facebook nhận bản mới từ lượt kế tiếp sau khi apply.

## Quyết định

Anh chốt 03/12/2026: "nếu ko bắt đúng chính xác bài của mình thì ko được comment, vì khách rất sợ comment nhầm", rồi "Làm bản sửa".

## Lỗi (bản đang chạy, V688)

Block `[engine] fb_comment_at_position` (2851). Phạm vi là nhánh comment bài của mình trong vòng comment của đăng nhóm (workflow 321): "Comment vào post của mình", và lượt đầu của "Comment tất cả" khi bài không chờ duyệt.

Cách làm hiện tại:
1. Chọn ô bình luận nằm trong khung có mã bài trùng bài vừa đăng.
2. Bấm vào ô đó.
3. Đọc mã bài trên link trang. Facebook đổi link sang `/groups/<nhóm>/permalink/<mã bài>/` ngay lúc bấm (thử thật 18/11).
4. Mã khác bài vừa đăng thì bỏ qua.

Còn 3 đường vẫn gõ mà chưa đọc được đúng mã bài:

1. **Link trang không đổi trong 3 giây:** block vẫn gõ và coi như đúng bài mình.
   - Mã bài tìm trong khung có thể bị gán nhầm cho ô của bài khác. Ngày 18/11 trên Facebook thật đã thấy: feed chưa nạp link bài, nên ô của bài khác có thể nhận mã bài vừa đăng.
   - Gặp lúc này thì comment rơi vào bài khác.
2. **Cú bấm báo lỗi:** block bấm lại ô đã đánh dấu rồi gõ, không đọc mã bài.
3. **Đang có hộp thoại bài khác mở sẵn mà không có mã theo dõi `__cft__`:** block chờ khoảng 2,4 giây rồi gõ. Nếu hộp thoại đổi bài chậm hơn thì comment rơi vào bài cũ.

Ô nhập `fb_comment_dialog_textbox` chỉ khớp trong `role=dialog`. Vì vậy bấm mà không mở hộp thoại thì lượt đó ra FB41, không gõ nhầm.

## Số đo (chỉ đọc, 7 ngày tới 03/12/2026)

Phạm vi: 132 chiến dịch đăng nhóm bật "Comment vào post của mình".

- 3.557 comment thành công.
- 3.238 comment có mã bài trong link comment, và tất cả đều đúng bài vừa đăng.
- 319 comment chỉ có link tạm `comment_id=client:…` và 10 comment không có link, nên không đối chiếu được.
- Dữ liệu đang lưu không cho biết lượt nào rơi vào 3 đường trên.

## Sửa

Nhánh bài của mình:

- **Sau cú bấm:**
  - Chỉ gõ khi link trang là đúng mã bài vừa đăng.
  - Chờ link đổi tối đa 6 giây (trước là 3 giây) cho máy chậm.
  - Link không có mã bài hoặc ra bài khác thì bỏ qua.
- **Cú bấm báo lỗi:** bỏ qua, không bấm lại.
- **Đang có hộp thoại bài khác mở sẵn:**
  - Chỉ gõ khi mã theo dõi của hộp thoại đã đổi, hoặc ô nhập cũ đã bị thay.
  - Bỏ cách chờ 2,4 giây rồi gõ.
- **Ngay trước khi nhấn Enter:** đọc lại mã bài trên link. Khác bài vừa đăng thì nhấn Escape để đóng hộp thoại và bỏ qua, không gửi.
- **Kết quả bước** (`auto_run_steps.output` của node `comment`):
  - Lượt bỏ qua có `ownCheck`, nhận một trong các giá trị: `not_on_page`, `click_failed`, `no_post_id`, `other_post`, `dialog_not_switched`, `changed_before_send`.
  - Comment bài của mình đã xác nhận đúng bài có `ownPostVerified: true`.

Lượt bị bỏ qua giữ cách cũ:
- không ghi dòng lịch sử, không tính lượt;
- `helpers.log` dùng câu đã có "Chưa thấy bài vừa đăng trên trang nhóm nên bỏ qua comment vào bài của mình";
- không có câu mới cho khách. `helpers.log` của block không vào tiến trình chiến dịch.

Không đổi:
- comment bài khác;
- comment seeding;
- block chỉnh comment 2874;
- cách nhận chờ duyệt;
- bộ cũ (block 34).

Giá phải trả: nếu Facebook mở đúng bài mình mà link không đổi trong 6 giây, comment đó bị bỏ qua thay vì gửi.

- Sinh: `node scripts/build-v710-sql.cjs`. Nguồn là code V688 (`scripts/build-v688-sql.cjs`), md5 trùng production đọc 03/12 (`scripts/fixtures/engine-v2-facebook/v710-live-20261203.json`).
- md5 code block: `32b177e7cd962c298d56dd680d921690` → `273939a34ecd10ff2f0dbe2afd463c0b`.
- Gỡ: `migrations/rollback_v710_engine_facebook_own_comment_exact.sql`. Chỉ chạy khi block còn đúng bản V710.

## Kiểm

`CHROMIUM_PATH=<Chrome> CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/engine-v2-facebook/v710-smoke.cjs`: 16 nhóm đạt.

1. **Code:** chạy được; gỡ các chỗ sửa ra đúng code V688.
2. **Chromium, trang nhóm giả** (`fb-group-fake.cjs`, thêm tuỳ chọn `dialogNoToken`). Mỗi ca chạy cả bản đang chạy lẫn V710:
   - Ca bình thường, "Comment tất cả", trang vừa tải chuyển sang trang riêng của bài: hai bản như nhau.
   - Bốn ca hở: ô chọn nhầm bài nổi bật mà link không đổi; cú bấm lỗi; hộp thoại cũ không có mã theo dõi và đổi chậm; hộp thoại đổi sang bài khác sau khi đã dán nội dung. Ở cả bốn ca, bản đang chạy comment nhầm bài, V710 không comment.
   - Ca giá phải trả: link không đổi dù đúng bài, V710 bỏ qua.
   - Comment bài khác: hai bản bấm và gõ y nhau.
3. **SQL trên PG17:**
   - preflight từ chối khi lệch;
   - apply đổi đúng block và danh mục bước, block khác không đổi;
   - apply lại bị từ chối;
   - gỡ về V688 rồi apply lại được;
   - bản dán kiểu CRLF không để lại code lệch.

Các ca cũ chạy trên code V710 đều đạt:
- `V572_CODE=v710 node scripts/engine-v2-facebook/v572-smoke.cjs`: 13 nhóm, vòng comment đăng nhóm.
- `V688_CODE=v710 node scripts/engine-v2-facebook/v688-smoke.cjs --no-sql`: 23 nhóm, comment seeding.

### Thử trên Facebook thật (03/12/2026)

Anh chọn "Thử thật trước". Môi trường: Chrome nối Claude in Chrome, tài khoản thử Lee Danh, "Nhóm private 1" (164469482423151).

- **Chuẩn bị:**
  - Đăng 1 bài thử "[Thử engine V710] bài thử comment bài của mình, vui lòng bỏ qua". Mã bài lấy như block 2873 (kích hoạt `focusin` trên các link của bài): 1437114605158626.
  - Chạy nguyên code block V710 trên trang thật. `page.*` chép từ `pageController.ts`; Enter là phím giả lập như engine. Hàm dựng bằng thẻ `<script>` mang nonce của trang.
- **R1, bình thường:**
  - Bấm ô bình luận của bài vừa đăng, link trang đổi sang `/permalink/1437114605158626/`, gõ rồi gửi. Hết 14 giây.
  - Kết quả `commented: true`, `ownPostVerified: true`.
- **R2, cố ý đưa sai mã bài** (`…/posts/1111111111111111/`):
  - `ownCheck: 'not_on_page'`, không bấm gì, không gửi gì.
- **R3, đang mở sẵn hộp thoại của bài khác** (1421355930067827, hộp thoại thật có mã theo dõi `__cft__`):
  - Bấm ô bài mình, link đổi sang đúng mã, chờ hộp thoại đổi theo cách chặt rồi gõ. Hết 14 giây.
  - Kết quả `commented: true`, `ownPostVerified: true`.
- **Soát:** mở lại từng bài bằng trang tải mới.
  - Bài thử có đúng 2 comment (R1, R3).
  - Bài 1421355930067827 không có comment thử nào mới.

Thấy thêm (có từ trước, không do V710): `commentUrl` đọc link của comment đầu tiên trong hộp thoại. Hộp thoại xếp theo "Phù hợp nhất", nên ở R3 `commentUrl` là link comment R1 (vẫn đúng mã bài, nhưng không phải comment vừa gửi).

Chưa thử: chạy trong app (cửa sổ chạy ngầm, Chromium 130), comment kèm ảnh.

## Đo sau khi apply

Đếm `ownCheck` và `ownPostVerified` trong `auto_run_steps.output` của node `comment` theo `run_id`. Lấy `run_id` từ `auto_campaign_details.data->>'runId'` của dòng Đăng bài. Mục đích là biết bao nhiêu comment bị bỏ qua vì từng lý do.

Giờ đầu sau apply (11:42–12:38 VN 03/12/2026): 16 chiến dịch, 72 bài đăng thành công.
- 38 comment bài của mình có `ownPostVerified: true`, mã bài comment trùng mã bài vừa đăng. Thêm 3 comment của lượt bắt đầu trước lúc apply (chưa có trường này), cũng đúng bài.
- 0 lượt bị V710 bỏ qua (không có `ownCheck`).
- Comment vào bài khác của "Comment tất cả" có `ownPostVerified: false`, mã bài khác bài vừa đăng. Đây là đúng thiết kế.
- 26 bài bị coi là chờ duyệt nên không comment bài của mình. Đây là cách nhận chờ duyệt có từ trước, không do V710.
