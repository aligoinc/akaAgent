# 06. Bảng lệnh: gõ "dừng", "Dũng", "sửa", "Sữa" thì mục đầu là việc trên chiến dịch bất kỳ (vòng 1)

Phát hiện: `run-pool-ui.cjs` hạt giống 1 (`palette.verbOnly` 7/9 từ thử): "dừng" → mục đầu "Tạm dừng: <một chiến dịch đang chạy>", Enter là tạm dừng chiến dịch không ai chọn.
Nguyên nhân: có động từ mà không có tên chiến dịch thì `rankPalette(…, '')` khớp mọi chiến dịch; so động từ sau khi bỏ dấu nên "Dũng" = "dung", "Sữa" = "sua".
Cách sửa: so động từ theo đúng dấu khách gõ (gõ không dấu vẫn nhận); không có tên chiến dịch thì không có mục việc; tên chiến dịch / tài khoản khớp cả câu gõ thì đứng trước mục việc. Tách phần dựng danh sách thành hàm thuần `buildPaletteItems` trong `src/shared/commandPalette.ts` để kiểm được. Mục đang chọn theo khoá, không theo vị trí (danh sách đổi khi đang mở). Không thêm câu gợi ý mới.
Giữ nguyên: thứ tự khi ô trống, cách chấm điểm, phím tắt.
