# V703: đăng nhóm còn "Đang đăng" thì chờ tiếp tới 5 phút, tách FB30 / FB05 khỏi FB42

Câu 11890 của hộp thư lỗi (bộ kiểm lỗi chiến dịch Facebook, engine v2). Anh chốt 01/12/2026 qua hộp chọn, "Viết luôn". Migration
[V703](../migrations/migration_v703_engine_facebook_group_post_posting_wait.sql), sinh bằng `node scripts/build-v703-sql.cjs` (nguồn kiểm
[`v703-live-20261201.json`](../scripts/fixtures/engine-v2-facebook/v703-live-20261201.json)), gỡ bằng
[rollback](../migrations/rollback_v703_engine_facebook_group_post_posting_wait.sql). Chỉ dữ liệu, **không cần build / phát hành Desktop**.

**Đã apply akachat 18:27:01 VN 01/12/2026** theo yêu cầu ("Apply V703"): sổ `20261201112701`, md5 sổ = file `9e8eb3b3…`, không apply lại; chạy thử trong giao dịch huỷ trước đó; block 2871 `1a6f21c1…` → `9345a22b…`, dấu hiệu `a2a3221d…` → `232a73c1…`, element 1841–1842, chính sách 590–591; 4 phút đầu 16 lượt chạy block mới đều đăng được, chưa lượt nào phải chờ thêm. [Biên nhận](../migrations/snapshots/engine-facebook-v703/apply-receipt.json). Nhánh `claude/fb-error-11890-posting-wait`, [PR #872](https://github.com/aligoinc/akaAgent/pull/872) đã merge `dev_3` 01/12 theo yêu cầu ("merge đi").

## Ca lỗi

- Khoá `err_engine_fb_action_failed|fb_post_group|click_post|Đăng bài thất bại vào *: Form đăng bài chưa đóng sau # giây` (FB42). Block 2871 chờ hộp
  Tạo bài viết đóng 60 giây (180 giây nếu có video) rồi báo thất bại, dù Facebook đang hiện gì.
- 56 lượt / 16 lần tạm dừng chiến dịch từ 23:07 VN 29/11 (sau V684) tới 16:47 VN 01/12, 14.525 lượt đăng nhóm.

## Đã kiểm (01/12, ảnh + DOM yêu cầu 49, 52–58; xem nhóm thật bằng trình duyệt, chỉ đọc)

| Facebook đang hiện lúc hết giờ | Lượt / lần dừng | Điều kiểm được |
|---|---|---|
| Vòng quay "Đang đăng" (`<div role="alert">` trong hộp, nút Đăng `aria-disabled`), không chữ đỏ | 40 / 13: tổ chức 321, 124, 132, 2312 | 10/10 DOM như vậy; 7/8 bài kiểm được trên nhóm **đã lên** (321: 3/3, sau 65–152 giây kể từ cú bấm). App ghi thất bại, cộng chuỗi, dừng chiến dịch oan |
| Chữ đỏ "Bạn tạm thời bị chặn thực hiện thao tác này" | 5 / 2: 2163 | 3/3 DOM; 5 nhóm khác nhau liền nhau ⇒ Facebook chặn tài khoản, không do nhóm |
| Chữ đỏ "Network request timed out" | 2 / 0: 1673 | 2/2 DOM; một bài đã lên, một bài không; tài khoản khác cùng máy đăng được cùng lúc ⇒ lúc hết giờ không biết được |
| Khác / chưa có ảnh | 9 / 1: 1097, 711, 575, 701, 729 | 701 hộp đóng ngay sau hạn; 711 bài nguồn lấy về rỗng; 1097 / 575 chưa có ảnh |

Không chỉ do số ảnh: 321 mỗi bài 46 ảnh 19,7 MB, 132 chỉ 1 ảnh 0,7 MB (bình thường 4 giây, có lượt lẻ Facebook trả lời chậm).

## Bản sửa (anh chốt)

1. **Còn "Đang đăng" thì chờ tiếp, tối đa 5 phút** kể từ cú bấm Đăng. Trong 60 giây đầu (180 giây có video) y như cũ; hết hạn mà còn vòng quay và
   chưa có chữ đỏ nào thì dò tiếp mỗi nửa giây, hộp đóng lúc nào là thành công lúc đó, chạy tiếp ngay. Vòng quay mất 2 lần dò liền mà hộp còn mở, hoặc
   có chữ đỏ, thì báo lỗi ngay như hôm nay (câu FB42 ghi đúng số giây đã chờ).
2. **Hết 5 phút vẫn "Đang đăng" → FB30** "Chưa xác nhận được bài đã đăng", xử lý như FB42: ghi thất bại, tính lượt, data đóng, cộng chuỗi, 4 lần liền
   thì tạm dừng. Mã FB30 thuộc lớp `unknown_delivery` nên kết quả ghi "không rõ đã giao" và dòng tiến trình là ⚠️ thay ❌; ghi chú khi dừng đủ 4 lần
   nối câu có sẵn của mã "Kiểm tra bài trên Facebook trước khi tự đăng lại." (anh duyệt 17/11).
3. **"Bạn tạm thời bị chặn…" → FB05** "Facebook đang tạm chặn tính năng này của tài khoản", xử lý như FB50: tạm dừng chiến dịch ngay, data về hàng
   đợi, không tính lượt, không cộng chuỗi; ghi chú "Facebook đang tạm chặn tính năng này của tài khoản (FB05).".
4. **"Network request timed out" → FB30** như mục 2 (không chờ thêm vì Facebook đã trả lời).

Không thêm mã lỗi mới; hai mã và câu đã có sẵn. Chỉ sửa bản "[engine]" của block 2871 (bộ cũ 2624, block bấm Đăng 2847 và block chia sẻ 2920 không
đổi), hai element mới (`GroupPostTemporarilyBlockedNotice`, `GroupPostNetworkTimeoutNotice`: chữ trong hộp thoại / form, bỏ ô soạn), hai dấu hiệu
`message` cho `fb_post_group`, hai dòng `auto_outcome_policies` nguồn `v703`. FB02 dò sớm (V673), FB48 / FB49 / FB50 / FB54 / FB56 giữ nguyên.

Cái giá: lượt "Đang đăng" thật sự treo mất thêm tối đa 4 phút (2 phút với video) trước khi báo; tài khoản đó chưa chạy data kế trong lúc chờ. Bộ canh
block treo (10 phút không thao tác) không dính vì block vẫn đọc trang mỗi nửa giây.

Máy khách giữ danh sách dấu hiệu suốt một lượt mở (`unit.settings`): lượt mở trước lúc apply mà gặp hai câu mới thì vẫn ra FB42 như hôm nay, các lượt
sau đúng mã.

## Theo dõi sau apply

Kết quả bước `verify_submit` (block 2871) có thêm `waitMs`, `postingWaited`, `reason` (`still_posting` / `network_timeout` / `temporarily_blocked`):

- Số lượt cứu được: `output->>'postingWaited' = 'true' AND output->>'posted' = 'true'`; thời gian: `waitMs`.
- FB30 / FB05 ở `fb_post_group`: `auto_engine_outcomes.error_code` `err_fb_post_not_confirmed` / `err_fb_feature_blocked`.
- Câu FB42 còn lại: `Form đăng bài chưa đóng sau # giây`.

## Kiểm

- `CHAT_REPO=<akaAgentChatApi> CHROMIUM_PATH=… LC_ALL=C node scripts/engine-v2-facebook/v703-smoke.cjs` (44 ca; `V703_ONLY=sql|fuzz|chromium`):
  - PostgreSQL 17 cục bộ dựng tới đúng phần production đọc 01/12: chính sách gộp FB42 / FB50 / FB30 / FB05 khớp production; apply chỉ đổi FB30 / FB05 ở
    đăng nhóm (mọi mã × thao tác × pha khác giữ nguyên), FB30 = FB42, FB05 = FB50 từng trường; không apply lại được; bản gỡ trả về như cũ.
  - Ngẫu nhiên 4.000 ca (chạy thử 40.000): trang đổi trạng thái bất kỳ theo thời gian, so với bản đang chạy và lời giải độc lập; bắt được các bản sửa
    sai cố ý (quá 5 phút, bỏ kiểm chữ đỏ, bỏ kiểm "Đang đăng", chờ từ trước hạn, báo FB30 sai). Vòng đầu tìm ra vòng quay hiện giữa hai lần đọc thì báo
    FB30 mà chưa chờ đủ, và chữ đỏ hiện cùng "Đang đăng" thì chờ thêm vô ích: đã sửa.
  - Chromium chạy nguyên code block bản V685 (đang chạy) và V703 trên trang nhóm giả dựng theo DOM thật, đồng hồ ảo: bản đang chạy tái hiện FB42 ở
    giây 60 trong mọi ca "Đang đăng".
  - `V703_DOMS=<thư mục DOM lỗi thật>` (không đưa vào repo) 25 DOM: 10 "Đang đăng" → chờ, đóng ở giây 95 thì thành công, không đóng thì FB30 ở giây 300;
    3 "bị chặn" → FB05; 2 "Network…" → FB30; FB49 / FB56 / FB42 và DOM đã đóng giữ nguyên.
- `FB_DESKTOP_ONLY=V703 … desktop-fb-smoke.cjs` (bộ lập lịch Desktop thật, 9 ca): FB30 như FB42, 4 lần liền thì dừng và data không chạy lại; FB05 dừng ngay,
  data về hàng đợi, không tính lượt; máy còn dấu hiệu cũ vẫn FB42; FB48 / FB50 / FB54 không đổi. Bốn ca chạy đúng code block V703 (chỉ
  rút ngắn hạn chờ): quá hạn rồi hộp đóng → dòng "thành công" (code đang chạy ra FB42), FB30 / FB05, 3 data liền có data 2 đăng chậm, thoát app lúc đang
  chờ thêm → SYS02 (data đóng, không đăng lại, không cộng chuỗi).
- `node scripts/engine-v2-facebook/v703-electron-smoke.cjs` (Electron thật, `BlockExecutor` + `PageController` + `PageTrace`, cửa sổ chạy ngầm ẩn như app,
  giờ thật, hơn 5 phút): 10/10. Hạn 5 phút mặc định của `BlockExecutor` không cắt block (FB30 ở giây 300,3), khoảng đứng không thao tác dài nhất 0,53 giây
  (bộ canh block treo là 10 phút), thoát app / đóng cửa sổ giữa lúc chờ thì block thoát ngay.

Chưa kiểm được: Facebook thật (không ép được một bài treo "Đang đăng" quá 60 giây; lượt đầu tiên chạy thật là lượt của khách sau apply). Giới hạn có sẵn:
block coi hộp biến mất là đã đăng, nên Facebook đẩy tài khoản sang trang khác (xác minh, đăng nhập) đúng lúc đang chờ thì cũng ra "thành công"; V703 làm
khoảng chờ dài hơn nên khi đo sau apply phải xem lượt cứu được có link bài không.
