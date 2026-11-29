# V683: đăng nhóm bị quản trị viên nhóm hạn chế → FB54, không gộp vào FB48

Câu 11742 của hộp thư lỗi (bộ kiểm lỗi chiến dịch Facebook, engine v2). Anh duyệt 29/11/2026 qua hộp chọn. Migration
[V683](../migrations/migration_v683_engine_facebook_group_member_post_limited.sql), sinh bằng `node scripts/build-v683-sql.cjs` (nguồn kiểm
[`v683-live-20261129.json`](../scripts/fixtures/engine-v2-facebook/v683-live-20261129.json)), gỡ bằng
[rollback](../migrations/rollback_v683_engine_facebook_group_member_post_limited.sql). Chỉ dữ liệu, **không cần build / phát hành Desktop**
(Desktop ≥ 9.9.0 có dấu hiệu theo câu block và tự nạp lại element khi gặp tên mới, như V597 / V673).

**Đã apply akachat 13:11:41 VN 29/11/2026** theo yêu cầu ("Apply V683"): sổ `20261129061141`, md5 sổ = file `5a393715…`, 2 giây, chỉ dữ liệu; block 2871 `2ce23f2d…` → `2b1b231c…`, bước 4 cùng md5, dấu hiệu `3c9abdec…` → `0d3968a2…`, element 1824, mã FB54 id 198, chính sách 534; không lỗi do V683 quanh phút apply. [Biên nhận](../migrations/snapshots/engine-facebook-v683/apply-receipt.json). Nhánh `claude/fb-error-11742-fb54`, PR [#841](https://github.com/aligoinc/akaAgent/pull/841) vào `dev_3` (mở 29/11 theo yêu cầu "Commit + mở PR"), merge `dev_3` 29/11 theo yêu cầu ("Merge PR #841").

## Ca lỗi

- Khoá `err_fb_group_post_request_failed|fb_post_group|click_post|Đăng bài thất bại vào *: Facebook báo gặp sự cố khi đăng bài` (FB48, V597).
  Đếm 29/11 ~12:00 VN: 8 lượt / 24 giờ, 0 lần dừng chiến dịch, bản 10.9.0; từ 21/11 có 47 lượt. Mọi lượt FB48 trên production thuộc một tổ chức
  (6 tài khoản, 3 nhóm).
- Khách thấy "Đăng bài thất bại vào <nhóm>: Facebook báo gặp sự cố khi đăng bài (FB48)", không biết lý do; FB48 tính lượt, cộng chuỗi, đóng data.

## Ảnh + DOM (yêu cầu 42, lượt 802185, 26/11, Desktop 10.7.0)

- Hộp "Tạo bài viết" còn mở, chữ đỏ "Chúng tôi gặp sự cố khi hoàn tất yêu cầu của bạn. Vui lòng thử lại." dưới nút Đăng (trong `role=dialog`),
  không có lớp "Đang đăng": Facebook đã từ chối bài.
- Phía sau hộp, trên trang nhóm: băng "Hoạt động của bạn bị giới hạn" + "Quản trị viên đã giới hạn để bạn chỉ được đăng 2 bài viết mỗi ngày cho
  đến Tháng 12 19, 2026, 9:17 SA." kèm link "Tìm hiểu thêm" (`/help/www/158630788063039`, aria-label "Tìm hiểu thêm về các hạn chế đối với việc
  đăng bài trong nhóm"). Câu là một text node trong `<span dir="auto">`, nằm trong `role=main`; cha ngoài cùng có `aria-hidden="true"` vì hộp
  thoại đang mở (không ảnh hưởng `hasVisibleElement`, chỉ xét style + kích thước). Trên ảnh, hộp thoại che nửa phải câu.
- Yêu cầu 3 của câu 585 (20/11, cùng tổ chức, nhóm khác, tài khoản khác) cũng có chữ đỏ này + băng "Hoạt động của bạn bị giới hạn" (theo ghi
  chú của session 585; yêu cầu 3 đã bị xoá khỏi DB nên không xem lại được).
- Facebook cho quản trị viên giới hạn số bài mỗi ngày của từng thành viên trong 12 giờ / 24 giờ / 3 / 7 / 14 / 28 ngày. Hạn 19/12 9:17 − 28
  ngày = 21/11 9:17; ở nhóm đó trước mốc này 23/23 lượt engine đăng được, sau mốc 12 được, 31 FB48.

## Bản sửa (anh chọn 29/11)

- Element mới `GroupMemberPostLimitNotice`:
  `//*[@role='main']//text()[contains(., 'Quản trị viên đã giới hạn để bạn')][not(ancestor::*[@role='dialog' or @role='article' or @contenteditable='true'])]/..`
  (bỏ hộp thoại, bài viết / bình luận trên trang, ô soạn để chữ khách gõ hay bài người khác không bị nhận nhầm).
- Block 2871 `[engine] fb_verify_group_post_form_closed` (bộ cũ 2624 không đổi): nhánh hết giờ, sau khi thấy chữ đỏ FB48
  (`GroupPostRequestFailedNotice`) thì xem thêm băng; có băng → câu FB54, không → câu FB48 như V597. Trả `ok:false` như FB48 (dòng "thất bại" +
  ảnh lỗi). Chỉ báo khi **cả hai** có mặt (anh chọn "Chữ đỏ FB48 + băng"): "Đang đăng", FB49, FB02 sớm giữ nguyên dù có băng.
- Dấu hiệu `message` mới ở cuối `facebook.error_signs`: câu FB54 → `err_fb_group_member_post_limited` (câu không chứa / không nằm trong chữ dấu hiệu
  nào đang có).
- Mã FB54 `err_fb_group_member_post_limited` (lớp `target_permanent` như FB48), câu cho khách anh duyệt: **"Quản trị viên nhóm đang hạn chế tài
  khoản đăng bài vào nhóm này"**, không có bước tiếp theo (`customer_help` NULL). Dòng khách thấy: "Đăng bài thất bại vào <nhóm>: Quản trị viên nhóm
  đang hạn chế tài khoản đăng bài vào nhóm này (FB54)".
- Chính sách FB54 (`fb_post_group`, nguồn `v683`, anh chọn "Đóng, không tính lượt") = chính sách gộp của FB48, chỉ đổi hai trường:
  `quota_effect = no_count` (bài không lên), `target_streak_effect = ignore` (hạn chế ở nhóm, không phải lỗi tài khoản). Ghi thất bại (trạng thái
  21), data đóng, chiến dịch chạy tiếp, tài khoản không khoá. Không hẹn lại data / chiến dịch.

## Kiểm

- `CHROMIUM_PATH=… CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/engine-v2-facebook/v683-smoke.cjs` (20 ca; `V683_ONLY=sql|chromium`;
  `V683_DOM=<trang .html giải nén từ DOM lỗi thật>` chạy thêm trên DOM thật, không đưa vào repo):
  - PostgreSQL 17 cục bộ dựng tới V673 + dòng dấu hiệu production 29/11 (block 2871, bước 4, element, chính sách gộp FB48 khớp production);
    migration chỉ thêm element / mã / một chính sách và đổi block / bước 4 / dấu hiệu; FB54 = FB48 trừ hai trường đổi ở cả ba pha; FB48 giữ
    nguyên; không apply lại được; bản gỡ trả block / bước / dấu hiệu / element, tắt mã + chính sách.
  - Chromium chạy code block bản V673 (đang chạy) và V683 trên trang nhóm giả dựng theo DOM 42: chữ đỏ + băng → cũ FB48, mới FB54 (60 / 180
    giây); không băng → FB48; băng mà bài đăng được / "Đang đăng" / FB49 / FB02 → như cũ; câu trong bài trên trang / ô soạn / băng ẩn → FB48.
  - DOM thật yêu cầu 42: XPath mới khớp đúng 1 băng; block cũ FB48, block mới FB54.
- `FB_DESKTOP_ONLY=V683 … desktop-fb-smoke.cjs` (bộ lập lịch Desktop thật): FB54 → dòng "thất bại … (FB54)", data đóng, không tính lượt, chuỗi 0,
  5 data liền vẫn chạy hết không tạm dừng; FB48 không đổi.
