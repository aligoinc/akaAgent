# Facebook mở nhầm “Chia sẻ lên nhóm” khi đăng bài

Đã cập nhật trên akachat lúc 14:40:50 ngày 14/12/2026 (giờ Việt Nam). Không chạy lại V783.
**Thoát hẳn akaAgent rồi mở lại** để nạp XPath mới nếu app đã lưu XPath cũ trong bộ nhớ. Không cần cài lại.
Nếu lần chạy trước đã bấm Đăng, kiểm tra bài đã lên chưa trước khi xử lý tiếp để tránh đăng trùng.

## Trường hợp đã tái hiện

Trên giao diện `/post/create`, dòng “Chia sẻ lên nhóm” có thể có mô tả “Tiếp cận nhiều người hơn…”.
XPath cũ dùng `contains(.,'Tiếp')` nên nhận cả đoạn mô tả bên trong nút. Bước tìm nút Tiếp diễn ra trước khi bấm Đăng.
Đây là khả năng khớp nhầm đã tái hiện trên DOM mô phỏng. Không có vết bấm thực tế của máy khách. Lỗi “Lỗi thực hiện truy vấn” sau khi bấm Đăng là hiện tượng riêng.

[Migration V783](../migrations/migration_v783_facebook_composer_next_xpath.sql) chỉ cập nhật `auto_elements` #1546 `FbComposerNextButton` cùng thời điểm cập nhật. XPath đã duyệt so khớp toàn bộ chữ sau khi chuẩn hóa khoảng trắng.

```xpath
//*[@role='button' and (normalize-space(.)='Tiếp' or normalize-space(.)='Tiếp theo' or normalize-space(.)='Next')]
```

Nút chỉ có `aria-label` mà không có chữ trong nội dung vẫn không khớp. Không thêm cách tìm dự phòng.
Các block 30, 2847 (trang cá nhân và nhóm), 2672, 2881 (đăng Page bằng giao diện) cùng dùng element này.
Giữ nguyên trình tự, chờ, nút Đăng và selector Tiếp dành riêng cho Reels.

## Kiểm chứng

- 12 ca Chrome ngoại tuyến gồm bài công khai có dòng giới thiệu, bài bạn bè, chỉ có nút Đăng, nút Tiếp trước hoặc sau dòng chia sẻ, nhãn lồng nhau, tiếng Việt và tiếng Anh. XPath mới loại đúng dòng giới thiệu và nhận đủ ba nhãn. Chưa chạy lại trên máy khách hay đăng bài thật sau khi đổi.
- [Trước khi sửa](../migrations/snapshots/fb-composer-next-v783/before.json) và [biên nhận](../migrations/snapshots/fb-composer-next-v783/apply-receipt.json). Thử cập nhật, kiểm tra sổ và gỡ trong một giao dịch kết thúc bằng ROLLBACK. Đọc lại thấy dòng gốc nguyên vẹn và chưa có V783 trong sổ.
- Khi áp dụng, ghi dòng sổ `20261214074050` trong cùng giao dịch. Đọc lại XPath và MD5 SQL khớp. Ba nút liên quan, bốn block và sáu đồ thị trong biên nhận giữ nguyên checksum. Không thay đổi schema, quyền, kết nối hay phát lệnh nạp lại PostgREST.
- [Gỡ thủ công](../migrations/rollback_v783_facebook_composer_next_xpath.sql) chỉ khi cần hoàn nguyên XPath. Tệp gỡ dừng nếu nội dung đã thay đổi. Sau khi gỡ cần nạp lại bộ nhớ của ứng dụng.
