# Trang Quản lý nhân viên Desktop: sửa giao diện (29/11/2026)

Cùng cách làm với Web (akaAgentWebApp #350, `docs/STAFF_MANAGEMENT_UIUX_20261129.md` ở repo đó). Chỉ đổi giao diện
(`src/renderer/src/pages/StaffManagementPage.tsx`, `components/StaffManagement/staffManagement.css`). Không đổi IPC,
repository, RPC, DB, quyền hay cách lưu (CAS, thử lại cùng yêu cầu, hiện mật khẩu khi bấm, đổi máy). Không thêm lượt đọc DB.

## Thay đổi

- Phòng ban thành cột lọc bên trái (cửa sổ dưới 1300px thì thành dải nút phía trên), dạng cây, có số nhân viên và trưởng
  phòng; mục đầu "Toàn tổ chức" hiện cả trưởng phòng của cấp tổ chức. Bảng cũ cao cố định 236px làm khuất phòng ban.
- Mỗi dòng có nút Sửa, Khóa / Mở khóa, Đổi máy (cột dính bên phải). Bỏ thanh công cụ tự coi người đầu tiên là "đang chọn".
  Hộp đổi trạng thái chọn sẵn trạng thái ngược lại khi mọi người được chọn cùng trạng thái.
- Đánh dấu nhiều dòng thì hiện thanh "Đã chọn N nhân viên · Đổi trạng thái · Đổi máy · Bỏ chọn" thay dải lọc trạng thái.
- 11 cột còn 6: Nhân viên (tên, SĐT, nhãn Quản trị), Trạng thái, Đăng nhập (tên đăng nhập + mật khẩu, nút chép), Phòng ban,
  Hạn sử dụng (ngày + "Còn N ngày"; ngày tạo ở chú thích), Thao tác. "Username" thành "Tên đăng nhập".
- Thêm nhân viên / phòng ban chọn sẵn phòng ban đang lọc; ô tìm có nút xóa; không có kết quả thì có nút "Xóa tìm kiếm và
  bộ lọc"; nút chuyển trang chỉ hiện khi quá 100 người.

Khác Web: không làm dạng thẻ cho điện thoại (cửa sổ Desktop rộng tối thiểu 1000px); giữ bảng màu riêng của Desktop. Ở cửa
sổ 1000–1300px bảng cuộn ngang một đoạn, cột nút thao tác vẫn hiện.

Ảnh (Electron thật, dữ liệu giả): [1530 sáng](assets/staff-management-uiux-20261129/01-desktop-1530-sang.png),
[1530 tối](assets/staff-management-uiux-20261129/02-desktop-1530-toi.png),
[1000px](assets/staff-management-uiux-20261129/03-desktop-sau-1000.png).

## Kiểm chứng

- `npx tsc --noEmit -p tsconfig.web.json` và `-p tsconfig.node.json`: sạch.
- `STAFF_FIXTURE_SHOW=1 ELECTRON_DISABLE_SANDBOX=1 xvfb-run -a -s "-screen 0 1600x1050x24" node scripts/run-staff-management-smoke-test.cjs`:
  đạt (IPC / repository / bridge thật, Electron thật). Bài đã sửa theo giao diện mới và thêm: nút trên dòng chỉ tác động
  đúng người, chọn sẵn trạng thái ngược lại, thanh chọn nhiều, chép tên đăng nhập / mật khẩu (đọc lại bằng `clipboard` của
  Electron), nút xóa bộ lọc, bố cục 1530px và 1000px.
- Bài này hỏng sẵn trên `dev_3` trước khi sửa: bản giả `supabaseClient` thiếu `desktopSession` /
  `isTrustedServerSupabaseConfigured` (thêm vào `currentUser.ts` ở #782). Đã vá bản giả; `STAFF_FIXTURE_SHOW=1` hiện cửa sổ
  vì chụp ảnh cửa sổ ẩn bị treo trong máy ảo.
