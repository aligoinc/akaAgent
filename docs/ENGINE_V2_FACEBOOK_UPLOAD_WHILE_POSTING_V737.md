# V737: đăng nhóm ra FB56 ("bài có thể đã lên nhóm") thì nhóm chia sẻ kèm đóng "không rõ đã đăng", không đăng lại

**Tình trạng:** **đã apply akachat 11:37:51 VN 08/12/2026** theo yêu cầu ("Mở PR và apply"; sổ `20261208043749`, md5 sổ = file `a241c2d8…`, không
apply lại; FB56 lớp `unknown_delivery`, dòng chính sách mới id 598; 0 lỗi 5xx quanh lúc apply;
[biên nhận](../migrations/snapshots/engine-facebook-v737/apply-receipt.json)). Trước đó chạy nguyên văn migration trên production trong giao dịch kết
thúc ROLLBACK: qua mọi chốt kiểm. Nhánh `claude/fb56-share-unknown`, [PR #954](https://github.com/aligoinc/akaAgent/pull/954) vào `dev_3`, chưa merge.

Tìm ra khi xử lý câu 42392 của hộp thư lỗi (V736). Anh chốt 08/12/2026 qua hộp chọn: "Đóng như FB30", câu mới cho Đăng bài, để nguyên 3 nhóm đang chờ.

Migration [V737](../migrations/migration_v737_engine_facebook_upload_while_posting_unknown.sql), sinh bằng `node scripts/build-v737-sql.cjs` (nguồn kiểm
[`v737-live-20261208.json`](../scripts/fixtures/engine-v2-facebook/v737-live-20261208.json)), gỡ bằng
[rollback](../migrations/rollback_v737_engine_facebook_upload_while_posting_unknown.sql). Chỉ dữ liệu, không DDL (không nạp lại schema PostgREST),
không đụng block nào (độc lập V736), **không cần build / phát hành Desktop** (đường đóng nhóm chia sẻ "không rõ" có từ 9.9.0).

## FB56 ra khi nào

Block 2871 (chờ hộp "Tạo bài viết" đóng sau cú bấm Đăng): hết 60 giây (180 giây nếu có video) mà hộp chưa đóng, trong hộp vừa có chữ đỏ "Không thể tải
file của bạn lên" vừa còn vòng quay "Đang đăng" (Facebook đang đăng dở thì một ảnh / video tải lỗi; ảnh + DOM yêu cầu 27 / 31). Chỉ có chữ đỏ, không còn
vòng quay thì là FB49 (về hàng đợi, đăng lại). V685 (29/11) đặt FB56: data đóng, không đăng lại (tránh đăng trùng), tính lượt, cộng chuỗi.

## Ca lỗi

- Mã FB56 thuộc lớp `transient` nên `report_v1` ghi kết quả bài chính "chưa giao" (`not_delivered`; dòng ~268: chỉ lớp `unknown_delivery`, pha
  `in_flight` hoặc evidence `deliveryState: unknown` mới là "không rõ"). Desktop chốt nhóm chia sẻ kèm theo kết quả đó
  (`closeFacebookEngineShareRuns`, campaignScheduler.ts:7328): `not_delivered` ⇒ SYS01, về hàng đợi, rồi được đăng lại.
- FB30 "Chưa xác nhận được bài đã đăng" cùng nghĩa (bài có thể đã lên) mà thuộc lớp `unknown_delivery` nên nhóm chia sẻ đóng UNK01.

## Số đo (chỉ đọc, 21 ngày tới 08/12/2026)

- FB56: 47 lượt / 21 tài khoản / 12 tổ chức (1421: 15, 701: 10, 132: 5…); bài 1 ảnh lẫn 12–46 ảnh, 11 lượt có video; 36/40 lượt có số đo báo ngay lúc hết 60 /
  180 giây (4 lượt chờ thêm 71–252 giây vì lúc đầu chỉ có "Đang đăng"); 44/45 lần bài kế tiếp của cùng tài khoản đăng được sau 1–13 phút.
- Bài FB56 có nhóm chia sẻ kèm: 5 bài, 14 nhóm, đều tổ chức 701 (lượt 1437638, 1446941, 1449206 ngày 30/11; 2866126 ngày 07/12; 2900075 ngày 08/12).
  Cả 14 nhóm về hàng đợi; sau đó **10 nhóm đã được chính tài khoản đó đăng lại thành công** (47 phút tới ~1 ngày sau). DB không cho biết bài FB56 gốc
  có lên không (bước lấy link không chạy), nên nếu đã lên thì 10 nhóm đó có 2 bài. 3 nhóm của lượt 2900075 còn "chờ xử lý" (anh chốt để nguyên).
- UNK01 của Đăng bài 7 ngày: 53 dòng, đều là nhóm chia sẻ kèm (bước `share_post`).

## Bản sửa

1. Mã FB56 sang lớp `unknown_delivery` (như FB30). Chính sách bài chính không đổi: dòng 537 khai đủ mọi trường mà dòng lớp `transient` (149) và
   `unknown_delivery` (142) khác nhau (bộ sinh kiểm). Khác duy nhất: kết quả ghi "không rõ đã giao".
2. Một dòng chính sách UNK01 × `fb_post_group` chỉ đặt câu lịch sử "Chưa xác nhận được bài đã lên nhóm này, không đăng lại để tránh trùng" (anh chọn;
   câu chung của UNK01 nói "tin đã tới"). Mọi trường khác như UNK01 chung.

## Khách thấy gì / cái giá

| | Trước | Sau V737 |
|---|---|---|
| Bài chính FB56 | ❌ … (FB56), "✅ Hoàn thành", data đóng, tính lượt, cộng chuỗi | ⚠️ … (FB56), không in "Hoàn thành"; data đóng, tính lượt, cộng chuỗi (như cũ) |
| Nhóm chia sẻ kèm | không dòng, về hàng đợi, không tính lượt, lượt sau đăng lại | ⚠️ Đăng bài "<nhóm>": Chưa xác nhận được bài đã lên nhóm này, không đăng lại để tránh trùng (UNK01); dòng "thất bại", data đóng, tính 1 lượt, không cộng chuỗi |
| Nhóm chia sẻ khi bài chính FB30 | ⚠️ … "Không xác nhận được tin đã tới; không gửi lại để tránh trùng (UNK01)" | câu mới như trên |

Giá: bài FB56 thật ra không lên thì các nhóm kèm mất lượt đăng đó (khách thêm lại nếu muốn). Đọc 08/12 không có cách nào biết từ DB.
FB56 ở thao tác khác đăng nhóm cũng đổi theo lớp, nhưng mã chỉ ra ở đăng nhóm (dấu hiệu chỉ cho `fb_post_group`, không luật tín hiệu, không block nào trả
mã này). Chỉ mục chống gửi lặp chỉ lấy `operationState = committed` nên "không rõ" không đổi gì ở đó.

## Kiểm thử

- `CHAT_REPO=<thư mục có node_modules/pg> LC_ALL=C node scripts/engine-v2-facebook/v737-smoke.cjs`: 9/9. DB thử như production sau V735 (chạy nguyên văn
  V703, V735; mã + chính sách V685), chính sách gộp FB56 / UNK01 đăng nhóm trùng bản chụp production; chạy nguyên văn migration: chỉ lớp FB56 và một dòng
  chính sách đổi, mọi mã × 12 thao tác × 3 pha × 3 trạng thái khác giữ nguyên; không apply lại được; bản gỡ về như cũ.
- `FB_DESKTOP_ONLY=V737 … node scripts/engine-v2-facebook/desktop-fb-smoke.cjs`: 5 ca, bộ lập lịch Desktop thật + code block 2871 bản V703 thật (đường FB56
  như production sau V736), trang giả "Đang đăng" + "Không thể tải file": trước bản sửa nhóm chia sẻ về hàng đợi (tái hiện lỗi); sau thì đóng UNK01 với
  câu mới, lượt 3 (bài chính + 2 nhóm), chuỗi 1; FB49 giữ nguyên; 4 bài FB56 liền vẫn tạm dừng chiến dịch. Cả bài 128/128.
- Phần kiểm trước của migration trên production trong giao dịch chỉ đọc: qua.

## Triển khai

Đã apply 11:37:51 VN 08/12/2026 bằng `scripts/make-migration-ledger-apply.cjs` rồi `supabase db query --linked -f` (chỉ dữ liệu, không nạp lại schema).
Có hiệu lực ngay với mọi bản Desktop ≥ 9.9.0 ở lượt báo kết quả kế tiếp (report_v1 đọc lớp mã mỗi lần).

Theo dõi sau apply: `auto_engine_outcomes` mã FB56 có `delivery_state = 'unknown'`; nhóm chia sẻ cùng lease ra `err_engine_unknown_delivery`, không còn
`err_engine_interrupted_before_send` sau FB56.
