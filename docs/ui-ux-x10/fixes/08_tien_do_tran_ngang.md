# 08. Cột Tiến độ làm dòng chiến dịch tràn ngang ở cửa sổ hẹp

**Phát hiện:** vòng 9, bộ kiểm giao diện hạt giống 7 trên mẫu data 1 (`run-pool-ui.cjs --seed 7 --pool <mẫu 1>`): 1 / 100 dòng tràn ngang 57px khi cửa sổ rộng 1024px. Dòng đó là ca sai cố ý (số data 1.000.000.000).

**Ví dụ:** cột Tiến độ ở 1024px rộng 116px; dòng chữ "Tạm dừng" và "1000000000/1000000000" nằm cùng một hàng, không được xuống dòng (`white-space: nowrap`), số rộng 161px nên đẩy cả dòng tràn.
Đo thêm: số thật lớn ("12345/64000", chiến dịch thật lớn nhất khoảng 64 nghìn data) cạnh chữ "Tạm dừng" cũng vượt 116px.

**Mong đợi:** dòng không bao giờ tràn ngang; số đã chạy / tổng vẫn đọc được.

**Nguyên nhân:** `.campaign-row2-progress-line` là flex một hàng, không cho xuống dòng, ô cột không có `min-width: 0`.

**Sửa (chỉ CSS, `src/renderer/src/styles/global.css`):**
- `.campaign-row2-progress { min-width: 0 }`.
- `.campaign-row2-progress-line` thêm `flex-wrap: wrap` (cột hẹp thì số xuống dòng dưới chữ trạng thái).
- Số (`> span`) có `max-width: 100%`, `overflow: hidden`, `text-overflow: ellipsis` (số vô lý mới bị cắt "…").

**Giữ nguyên:** chữ trạng thái, cách tính số, cửa sổ rộng (số vẫn nằm cùng hàng khi đủ chỗ), chiều cao dòng (vẫn 58px ở các ca đã đo).

**Bộ kiểm:** ca sai cố ý "count" thêm hai cặp số thật lớn (12345/64000, 99998/99999).

**Phạm vi:** giao diện mới, danh sách chiến dịch. Giao diện cũ không đổi.
