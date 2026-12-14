# V734: kết bạn gặp trang xác minh / đăng nhập → FB04 / FB43 (câu 20205)

Câu 20205 của bộ kiểm lỗi Facebook. Anh duyệt "Làm bản sửa" ngày 08/12/2026, sau khi yêu cầu ảnh chẩn đoán 63 không có ảnh
(máy khách không mở lại app từ 29/11).

## Lỗi

Bước kết bạn của workflow 323 (nhắn tin bạn bè) và 324 (nhắn tin theo UID) chạy block 2856 `[engine] fb_add_friend`. Block này không xét
đường dẫn trang. Khi Facebook chuyển trang cá nhân sang trang xác minh (`/checkpoint/…`) thì trang không có nút kết bạn, block trả
`ok: false` với `err_fb_add_friend_unavailable` (FB22).

Bản sửa câu 533 (bộ lập lịch đọc trạng thái trang) không bắt được vì hai lý do:

- block trả `ok: false` nên bước bị coi là bước lỗi, và `pageStateOf` bỏ qua bước lỗi;
- dòng lịch sử do `logFacebookFriendMilestone` dựng không có `operationState`, cộng dấu gửi mức 1 của bước 17, nên `placeRow` xếp pha
  `after_send`.

Kết quả là data bị đóng, tài khoản vẫn "đã đăng nhập", và tài khoản nhận hết data này tới data khác.

## Số đo (chỉ đọc production)

Lượt lỗi được ghép với bước `nav_profile` (block 2841, `output.currentUrl`) của cùng lượt.

- 24/11–02/12: 939 lượt FB22. Trong đó 328 lượt ở trang xác minh, cả 328 của một tài khoản / một chiến dịch, 29/11 09:20–10:52 VN.
  611 lượt còn lại là trang cá nhân thật (FB22 đúng thiết kế).
- 330 lượt FB22 của chiến dịch đó đều ở pha `after_send`, `not_delivered`, data "hoàn thành".
- 02/12–08/12: 438 lượt FB22 trên 19 tài khoản, không lượt nào ở trang xác minh hay trang đăng nhập. Lỗi mới gặp một lần, bản sửa là để phòng.

## Sửa (chỉ dữ liệu, chỉ bản engine)

[migration_v734_engine_facebook_add_friend_login_page.sql](../migrations/migration_v734_engine_facebook_add_friend_login_page.sql),
sinh bằng `node scripts/build-v734-sql.cjs`. Nguồn kiểm là `scripts/fixtures/engine-v2-facebook/v734-live-20261208.json` (có nguyên văn
code block đọc 08/12). Phần code mới ở `scripts/engine-v2-facebook/v734-add-friend-login-page.fragment.js`.

Block 2856 có thêm hàm `loginPageState`. Hàm đọc `location.href` theo cùng mẫu đường dẫn với bộ lập lịch (`facebookPageStateSignal`):

| Đường dẫn trang | Mã trả về |
|---|---|
| `/checkpoint`, `/challenge`, `/two_step_verification`, `/two_factor`, `/recover`, `/confirmemail` | `err_fb_checkpoint` (FB04) |
| `/login` | `err_engine_fb_logged_out` (FB43) |

Khi gặp hai loại trang này, hàm trả `actionResult` với `operationState: 'not_committed'`. Kết quả chỉ ghi đường dẫn, không ghi query
(query có thể chứa UID).

Hàm được gọi ở hai chỗ:

- ngay đầu nhánh engine, trước lượt chờ nút 5 giây;
- lại một lần ở nhánh không thấy nút, để bắt trường hợp Facebook chuyển trang trong lúc chờ.

Host nhận `actionResult` qua `logExplicitActionResultStep` rồi `detailInputOutcome` (pha `before_send`, mã trực tiếp). Đường này có từ
Desktop 9.9.0, bản đầu chạy engine Facebook (đã kiểm ở commit nền 0ca740cf). Chính sách FB04 / FB43 có sẵn từ V559, chạy giống mọi
FB04 / FB43 khác:

- data chưa gửi về hàng đợi;
- tài khoản chuyển sang "checkpoint" hoặc "chưa đăng nhập", dừng tài khoản ở lượt này;
- không tính lượt, không cộng chuỗi data lỗi, không ghi dòng lịch sử.

Ghi chú khách và câu tiến trình dùng câu đã duyệt của FB04 / FB43, không có câu mới.

Data đã nhắn tin thành công ở bước trước trong cùng lượt thì `report_v1` không trả về hàng đợi (`no_requeue_after_delivery`), nên không
nhắn trùng.

Những gì không đổi:

- trang cá nhân thật chạy y như cũ;
- nhánh bản cũ của block (`facebookFriendOutcomeVersion !== 1`, có 18 dòng CRLF) không đổi;
- bộ cũ (block 39) và sổ chép block không đổi;
- dòng danh mục bước 17 chỉ đổi `reviewed_code_md5`.

Migration không chép nguyên code mới mà thay từng đoạn bằng `replace()` trên code đang có trong DB. Các đoạn thay chỉ có LF, nên file
migration không chứa CR và không bị hỏng khi gửi qua MCP hay SQL Editor. Không DDL, không làm PostgREST nạp lại schema. Desktop đọc
code block mỗi lượt nên có hiệu lực ngay, không cần build Desktop.

Code block cũ md5 `e8712f55…`, code mới md5 `472c2019…`.

## Kiểm thử

Bài kiểm riêng, chạy với `CHAT_REPO=<akaAgentChatApi> LC_ALL=C`:

```bash
node scripts/engine-v2-facebook/v734-smoke.cjs
```

34 kiểm tra. Bài này chạy đúng code block 2856 bản production và bản V734 trong vm (như workflowEngine), trên các loại trang sau:

- 8 trang xác minh / đăng nhập: bản production ra FB22 sau lượt chờ 5 giây; bản V734 ra FB04 / FB43, không đọc element, không bấm;
- 9 trang cá nhân (có nút, đã gửi, chờ chấp nhận, đã là bạn, không nút, `/loginhelper`, chữ checkpoint / login chỉ ở query, tên miền
  khác, đọc địa chỉ lỗi): bản V734 ra y hệt bản production;
- Facebook chuyển trang trong lúc chờ nút; lượt đã huỷ; nhánh bản cũ.

Phần SQL trên PG17 kiểm:

- preflight từ chối khi block, bước 17, bộ cũ, mã, chính sách hoặc sổ migration lệch;
- apply giữ nguyên CR của nhánh bản cũ, apply lại bị từ chối;
- gỡ trả về đúng từng byte code cũ;
- DB nhận thẳng mã block trả về, và chính sách hiệu lực của `fb_add_friend` trước lúc gửi là về hàng đợi, dừng tài khoản, đổi trạng thái
  đăng nhập.

Bộ lập lịch Desktop thật (7 ca):

```bash
FB_DESKTOP_ONLY=V734 node scripts/engine-v2-facebook/desktop-fb-smoke.cjs
```

- production tái hiện lỗi;
- trang xác minh → FB04, data về hàng đợi, tài khoản checkpoint, data 2 không chạy;
- trang đăng nhập → FB43;
- trang cá nhân có / không có nút y như cũ;
- đã nhắn tin rồi mới gặp trang xác minh → data đóng, không nhắn trùng;
- trang chuyển trong lúc dò nút → FB04.

## Apply / gỡ

Đã merge `dev_3` qua [#951](https://github.com/aligoinc/akaAgent/pull/951) lúc 13:54 VN 14/12/2026 và apply akachat lúc 13:55:23 VN
14/12/2026 theo yêu cầu ("Merge và apply luôn đi"). Sổ `20261214065522`, md5 sổ = file `ea88ef2c…`, không apply lại.
Chạy thử trong giao dịch rồi huỷ trước khi apply. [Biên nhận](../migrations/snapshots/engine-facebook-v734/apply-receipt.json).

- Apply: chạy file migration. Đây là migration chỉ dữ liệu, apply được bất cứ lúc nào. Kiểm lại sổ ngay trước khi apply.
- Gỡ: `migrations/rollback_v734_engine_facebook_add_friend_login_page.sql`. Chỉ chạy khi block đang đúng bản V734.
