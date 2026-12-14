# V775: ảnh FB24 của hộp thư Page thấy danh sách đang lọc

Tình trạng: **đã apply akachat 22:58:31 VN 12/12/2026** theo yêu cầu ("Apply V775"; sổ `20261212155815`, md5 sổ = tệp `b5ef07fc…`, không apply lại; [biên nhận](../migrations/snapshots/engine-facebook-v775/apply-receipt.json)). Chỉ dữ liệu (khối 2885 + md5 đã duyệt của bước 20), không đổi RPC, không nạp lại schema.

## Vì sao

Desktop 11.8.0 chưa tự chụp FB24, nên khối 2885 lấy mẫu: 1 / 3 lượt FB24 (theo mã data, tới hết `EVIDENCE_UNTIL`) trả `ok: false` để app chụp ảnh + DOM. App chụp sau khi khối kết thúc, mà khối đã xoá ô tìm kiếm trước bước xác minh tên. Ảnh yêu cầu chẩn đoán 110 (22:30:55 VN 12/12) chỉ thấy ô tìm kiếm trống, danh sách đầy đủ và khung chat của khách trước đó, nên không biết hai dòng trùng tên khách là hai ai (5 / 8 lượt FB24 sau V773 là ca này).

Anh chốt 12/12: "Sửa chỗ chụp".

## Sửa gì

Lượt FB24 được lấy mẫu (đúng điều kiện cũ: Desktop chưa tự chụp, trong hạn, mã data chia hết cho 3) gõ lại đúng chữ đã tìm ra khách (tên rút gọn nếu lượt đó tìm lại bằng tên rút gọn) và bấm lại kết quả tìm kiếm, chờ danh sách lọc rồi mới trả kết quả. Bấm kết quả tìm kiếm chỉ lọc danh sách hội thoại, không mở hội thoại nào.

Không đổi:

- Kết quả trả về (FB24, `reason`, `headerCheck`, `rowPick`, `evidenceSample`), mã lỗi, chính sách, lịch sử.
- Không bấm dòng hội thoại, không nhập, không gửi gì thêm. Bước gõ lại lỗi hoặc bị huỷ thì bỏ qua, vẫn trả FB24.
- Lượt ngoài mẫu, hết hạn, Desktop mới tự chụp, lượt gửi được, FB23: từng bước y như V774.
- Lượt sau tự xoá ô tìm kiếm trước khi tìm (`prepareInboxSearch`, như mẫu FB23).

Lượt được lấy mẫu dài thêm khoảng 10 giây (gõ + chờ + bấm + chờ).

## Kiểm trên máy

- `CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/engine-v2-facebook/v775-smoke.cjs`:
  - PostgreSQL 17: từ chối nguồn lệch và chạy lặp, chạy thử ROLLBACK, áp dụng, gỡ về đúng từng byte, áp dụng lại.
  - Hộp thư giả (bài kiểm V773): 90 ca V773 vẫn đạt với khối V775; 5 ca FB24 lấy mẫu (hai dòng cùng tên, danh sách lọc không ra dòng, bấm dòng ra người khác, tìm bằng tên rút gọn, khung chat kẹt) có kết quả, số lần bấm dòng, nhập, gửi y như V774 và lúc trả kết quả ô tìm kiếm còn tên khách (V774: trống); 5 ca không lấy mẫu y như V774 từng bước; lỗi / huỷ lúc gõ lại vẫn trả FB24.
  - 5 bản cố tình làm hỏng đều bị bắt.
- `FB_DESKTOP_ONLY=V77 node scripts/engine-v2-facebook/desktop-fb-smoke.cjs` (bộ lập lịch Desktop thật; khuôn kết quả không đổi).

## Áp dụng / gỡ

| | md5 |
|---|---|
| Khối 2885 trước (V774) | `d8aae106be2ab1f2cddf924567fd773f` |
| Khối 2885 sau | `cba7b3598aae099d2dabecb79f74c91a` |
| `migration_v775_facebook_page_inbox_fb24_evidence.sql` | `b5ef07fc09ee98efbdebe76b87ce9a3a` |
| `rollback_v775_facebook_page_inbox_fb24_evidence.sql` | `5bfccfd75191e01d243826a589aa5cc2` |

Sinh bằng `node scripts/build-v775-sql.cjs` (`--check` so tệp). Sửa khối 2885 về sau thì dựng từ `require('./build-v775-sql.cjs').NEW_CODE`. Gỡ V775 bằng tệp gỡ (trả khối về V774 và xoá dòng sổ).
