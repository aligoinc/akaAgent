# Bản thiết kế: lọc và sắp xếp tài khoản, chiến dịch (Desktop)

Bản chép từ artifact https://claude.ai/artifact/36Q6DpUEnr7eYgrdNb427j (phiên bản `1797236085-4e10`, 14/12/2026),
để agent không mở được claude.ai (Codex) vẫn đọc được. Luật nghiệp vụ và các câu anh đã chốt nằm ở
[phương án](../../ACCOUNT_CAMPAIGN_LIST_SORT_PLAN.md); khi thiết kế và phương án khác nhau thì theo phương án.

Đây là bản vẽ, không phải code để chép vào app. Dữ liệu là mẫu, hôm nay cố định 14/12/2026 10:30.
Các tệp không mở thẳng bằng trình duyệt được (cần trình chạy của loại artifact "Design", `support.js` không có ở đây).

## Cách đọc một tệp `.dc.html`

- `<style>`: màu, cỡ chữ, khoảng cách. Màu bám theo biến giao diện sáng của app (`src/renderer/src/styles/global.css`).
- Phần trong `<x-dc>`: bố cục. `{{ten}}` là giá trị lấy từ `renderVals()`; `<sc-if value="…">` là hiện khi đúng;
  `<sc-for list="…" as="x">` là lặp; `<dc-import name="X" …>` là gắn tệp `X.dc.html` với thuộc tính ban đầu.
- `<script type="text/x-dc">`: dữ liệu mẫu và lớp `DCLogic`. `renderVals()` tính mọi thứ hiển thị: đây là chỗ đọc luật lọc,
  thứ tự nhóm, bậc trạng thái, cách sắp, chữ trên nút.

## Các tệp

| Tệp | Là gì |
|---|---|
| `Main.dc.html` | Trang Chiến dịch: cột tài khoản rộng khoảng 300px bên trái + danh sách chiến dịch |
| `AccountColumn.dc.html` | Cột tài khoản, bấm thử được: ô tìm, nút "Lọc"/"Lọc (N)" mở form "Lọc tài khoản" (Nền tảng, Đăng nhập, Trạng thái chạy, Nhóm tài khoản, kèm số đếm; "Bỏ lọc", "Xong"), ô "Sắp xếp", dòng "Đang lọc · n/tổng tài khoản · Bỏ lọc", thẻ tài khoản có dòng mốc thời gian. Mảng `ACCOUNTS` (11 tài khoản đủ loại), `TYPES` (thứ tự nhóm), `SORTS` (5 cách sắp) |
| `AccountFilterOpen.dc.html` | Cột tài khoản đang mở form lọc, lọc Zalo + Chờ chạy |
| `AccountSortOpen.dc.html` | Cột tài khoản đang mở ô sắp, chọn "Tạo gần nhất" |
| `CampaignList.dc.html` | Danh sách chiến dịch, bấm thử được. Thanh lọc theo thứ tự: Sắp xếp → nút chiều (ẩn khi "Mặc định") → Tìm chiến dịch → Thời gian ("Lịch gửi · 7 ngày", menu "Lọc theo {cột}") → Trạng thái, Tài khoản, Nền tảng, Loại. Cột ngày cuối đổi tiêu đề theo cách sắp, rê chuột thấy "Lịch gửi: …". Mảng `C` (11 chiến dịch, có 1 bản nháp), `SORTS` (6 cách sắp) |
| `CampaignSortOpen.dc.html` | Danh sách chiến dịch đang mở ô sắp, "Ngày tạo · Cũ nhất" |
| `CampaignOldServer.dc.html` | App mới gặp DB chưa có bản mới: ô sắp khóa, câu "Cần cập nhật máy chủ để sắp xếp chiến dịch" |
| `canvas.json` | Vị trí các bảng trên canvas |

Các ô Trạng thái, Tài khoản, Nền tảng, Loại của chiến dịch trong bản vẽ chỉ để giữ chỗ: giữ nguyên ô lọc hiện có của app.
