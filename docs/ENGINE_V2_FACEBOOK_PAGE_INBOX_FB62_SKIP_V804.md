# V804: FB62 hộp thư Page bỏ qua khách thay vì đưa lại hàng đợi

**Trạng thái:** đã apply akachat 10:14:00 VN 17/12/2026 theo yêu cầu ("Apply luôn"; sổ `20261217031356`, md5 sổ = tệp `7f91f95b…`, không apply lại; [biên nhận](../migrations/snapshots/engine-facebook-v804/apply-receipt.json)). 3 khách treo đã đóng, 77857 / 77861 hoàn thành lúc 10:14:17 VN. Migration [migration_v804_facebook_page_inbox_fb62_skip.sql](../migrations/migration_v804_facebook_page_inbox_fb62_skip.sql),
bản gỡ [rollback_v804_…](../migrations/rollback_v804_facebook_page_inbox_fb62_skip.sql), sinh bằng `node scripts/build-v804-sql.cjs` (`--check` so tệp).

## Vì sao

V797 (15/12/2026) cho khối 2885 tải lại hộp thư Page khi ô tìm kiếm không hiện gì (không có danh sách, không có câu "Không tìm thấy kết quả"); vẫn không
hiện thì trả FB62 "Hộp thư Page trên máy không tìm được khách": khách về hàng đợi 30 phút, cộng chuỗi, 4 khách liền thì tạm dừng chiến dịch. V797 dựa trên
giả định ô tìm kiếm im lặng nghĩa là trang trên máy kẹt (ca 77118: cửa sổ chạy ngầm quá thấp).

Kiểm 16–17/12/2026 (chỉ đọc) thấy giả định sai với một nhóm khách: tên 1–2 ký tự, hoặc tên bằng chữ kiểu đặc biệt (nhiều byte), mà Facebook không tìm ra
cũng làm ô tìm kiếm im lặng.

| Nhóm tên khách | Trước V797 (13–15/12) | Sau V797 |
|---|---|---|
| 1–2 ký tự | 10 lượt: 3 gửi được, 7 FB23 | 28 lượt: 6 gửi được, 21 FB62 |
| Chữ kiểu đặc biệt | 2 lượt: 2 FB23 | 3 lượt: 3 FB62 |
| Bình thường | 0 FB62 | 4 FB62, đều của 77118 (máy lỗi thật) |

Mấy khách đó đã ra FB23 5–7 lần ở các chiến dịch cũ của cùng tài khoản. Với V797 họ quay lại mỗi 30 phút, mỗi lần mất 40–60 giây (tải lại hộp thư);
khi các khách khác chạy hết thì chuỗi lỗi đủ 4 và chiến dịch dừng với câu "Hộp thư Page trên máy không tìm được khách", sai với trường hợp này
(77857 dừng 12:51 VN 16/12 khi chỉ còn 1 khách; 77861 dừng 22:35 VN 16/12 khi chỉ còn 2 khách).

## Anh chốt (17/12/2026, qua hộp chọn)

- "Skip qua đi cho chắc, có ảnh chụp cho khách đối chứng rồi": khách bị FB62 thì bỏ qua luôn, không chạy lại.
- Dòng lịch sử ghi **Thất bại** (không phải "Không tồn tại" như FB23: FB23 là Facebook đã trả lời là không có người đó; FB62 là Facebook không trả lời
  nên chưa biết khách có hay không). Câu giữ nguyên câu đã duyệt "Hộp thư Page trên máy không tìm được khách (FB62)".
- **Không dừng chiến dịch** khi nhiều khách liền FB62. Máy lỗi thật như 77118 thì cả danh sách bị bỏ qua (anh chấp nhận; khách xem ảnh lỗi để biết).
- Đóng 3 khách đang quay vòng ở 77857 / 77861 và cho hai chiến dịch hoàn thành (làm sau khi apply).

## Đổi gì

Chỉ dữ liệu: dòng chính sách FB62 × `fb_message_page_inbox_customer` (nguồn `v797`) đổi cho giống FB61 / FB26 của hộp thư Page.

| Trường | V797 | V804 |
|---|---|---|
| `target_effect` | `requeue_after` (30 phút) | `complete` |
| `detail_mode` / `detail_status_id` | `suppress` / — | `write` / 21 "Thất bại" |
| `target_streak_effect` / `streak_threshold` | `increment` / 4 | `ignore` / — |
| `campaign_effect` | `pause` | `none` |
| `pace_mode` | `none` | `full` |
| `quota_effect` | `no_count` | `no_count` (không đổi) |

Chính sách gộp của FB62 sau V804 giống hệt FB61, chỉ khác câu và nhóm lỗi (`transient`). Không đổi khối 2885 (vẫn tải lại hộp thư một lần trước khi trả
FB62), mã, câu, hàm (không nạp lại schema PostgREST). `customer_help` của FB62 (V798) không còn được dùng vì FB62 không dừng chiến dịch nữa.

## Kiểm

- `CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/engine-v2-facebook/v804-smoke.cjs` (6): từ chối khi chưa có V797 / V798, khi dòng FB62 khác bản V797,
  khi chạy lại; apply chỉ đổi đúng dòng, FB62 gộp giống FB61; bản gỡ trả về đúng bản V797.
- `FB_DESKTOP_ONLY=V804 … desktop-fb-smoke.cjs`: bộ lập lịch Desktop thật, 6 khách liền FB62 → mỗi khách đóng, dòng lịch sử "thất bại" với câu đã duyệt,
  không tính lượt, chuỗi 0, chiến dịch không dừng; 1 FB62 lẫn giữa khách gửi được chỉ đóng đúng khách đó.
- Chạy thử trên production 17/12 (giao dịch tự huỷ): kiểm trước / sau đạt, lint giữ 22 dòng như trước, cùng câu sửa dữ liệu 77857 / 77861 đạt.

## Gỡ

`rollback_v804_…sql`: trả dòng FB62 về bản V797 (khách về hàng đợi 30 phút, 4 khách liền thì dừng), xoá dòng sổ. Gỡ V804 trước rồi mới gỡ V798 / V797.
