# Vòng kiểm thử phương án tốc độ và giao diện (docs/UI_UX_SPEED_PLAN.md)

Bắt đầu 16/12/2026, nhánh `claude/ui-ux-x10-dev3-loop` (mốc trước vòng lặp: `2216cc181`).
Yêu cầu: lặp "lấy mẫu ngẫu nhiên → kiểm → sửa → kiểm lại mẫu cũ" tới khi 3 vòng liền không còn lỗi.
Phương án sửa: agent mô hình cao hơn viết; Claude code giao diện / `src/shared` / bài kiểm, Codex chỉ code tiến trình chính.

## Bộ kiểm

| Bộ | Lệnh | Data |
|---|---|---|
| Phần lõi | `node scripts/ui-speed-loop/fuzz-pure.cjs --seed N --pool <thư mục> [--n 3000]` | 2.500 chiến dịch thật + 591 ghi chú thật + 4.000 dòng data thật (đọc DB chỉ đọc, để ngoài repo), data sinh có đáp án, data sai cố ý |
| Giao diện | `node scripts/ui-speed-loop/run-pool-ui.cjs --seed N --pool <thư mục>` | 100 chiến dịch thật mỗi hạt giống (10% bị làm sai cố ý), component thật + IPC giả, khổ 1440 và 1024 |
| App thật | Codex Computer Use trên bản dựng từ worktree | tài khoản thử, chỉ đọc và bấm |

Phần lõi kiểm: lý do ngắn, chữ trên dòng, tổng lượt "Hôm nay", câu Tổng quan, ô dán danh sách (15 kiểu dòng, 10 kiểu viết SĐT), bảng lệnh, bộ gộp sự kiện của tiến trình chính (đồng hồ giả), kho dòng tiến trình (cả máy bị chỉnh lùi giờ), bộ nhớ trang.

## Vòng 1 (16/12)

Phần lõi: hạt giống 1, 2, 3 × 3.000 (~925 nghìn phép kiểm mỗi hạt giống). Giao diện: hạt giống 1.

| # | Lỗi | Ví dụ | Bên |
|---|---|---|---|
| 1 | Ô dán danh sách mất tên / mất SĐT | dấu cách cứng trong SĐT ("0901 000 013" chép từ web) → mất tên; "1) Kieu Lan 0901.000.012" → tên "1) Kieu Lan"; "12. 0901 000 015 Chị Lan" → SĐT 120901000015; "Phòng 302 0901 000 016" → SĐT sai; "Hạnh Mai (+84…)" → tên "Hạnh Mai ( )" | giao diện (`src/shared/quickPaste.ts`) |
| 2 | Chiến dịch SMS bị báo "Mất đăng nhập" / "Đang kẹt" | tài khoản SMS luôn `chưa đăng nhập`, sẵn sàng là có máy gửi | giao diện (`campaignShortReason.ts`) |
| 3 | Ghi chú không phải chữ làm lỗi; giờ "chạy tiếp lúc 25:99 40/13" vẫn hiện | data sai cố ý | giao diện |
| 4 | Trạng thái lạ / rỗng làm chữ trạng thái trống | data sai cố ý | giao diện (`campaignRowView.ts`) |
| 5 | Lịch tuần / tháng hiện lộn thứ tự, số 0 đầu, lặp, câu quá dài | "3,4,5,6,8,7,2" → "Thứ 3, …, chủ nhật, thứ 7, thứ 2"; "01, 02, …, 31" | giao diện (`campaignOverviewText.ts`) |
| 6 | Khung tiến trình đứng khi máy bị chỉnh lùi giờ | hẹn giờ vẽ theo `Date.now()` | giao diện (`campaignLogStore.ts`) |
| 7 | Bảng lệnh: gõ "dừng", "Dũng", "sửa", "Sữa" thì mục đầu là "Tạm dừng: <chiến dịch bất kỳ>" | Enter là tạm dừng chiến dịch không ai chọn | giao diện (`CommandPalette.tsx`) |

Không coi là lỗi: tổng "Hôm nay" kiểu 130/120 khi giới hạn bị hạ giữa ngày (số thật); lỗi tải tệp ảnh của trang thử (đường dẫn `file:///smoke`).

App thật: app tự đăng nhập bằng tài khoản ghi nhớ (dung2) bị từ chối ("Tên đăng nhập hoặc mật khẩu không đúng."), chờ anh đăng nhập.
Tài khoản `dung` (staff 15) đang gắn với máy MacBook-Pro-cua-akabiz-2 và máy đó đang mở app 12.1.0, nên Mac mini này không đăng nhập được; đổi máy trong DB chờ anh duyệt.

### Sửa vòng 1

Phương án ở `docs/ui-ux-x10/fixes/01`–`06` (gộp lỗi 2 và 3 vào `02`). Mọi bản sửa ở giao diện / `src/shared`, không đụng tiến trình chính nên không giao Codex.

| Phương án | Sửa | Ghi chú |
|---|---|---|
| 01 ô dán | chuẩn hoá chữ số toàn khổ / ký tự ẩn / dấu cách Unicode; bỏ số thứ tự (tab, `. ) : -`); tách cụm số thành SĐT hợp lệ theo `normalizeImportPhone`, mẩu số đầu không thuộc SĐT trả về tên; dọn ngoặc lẻ / rỗng | lần chạy lại đầu còn lỗi thật: số thứ tự trước tên bắt đầu bằng ký hiệu ("4 - •Cộng Đồng…", "2 - ❤️Hẹn Hò…") chưa bỏ; đã sửa (`NAME_NUMBERING` nhận mọi ký tự không phải số / khoảng trắng) |
| 02 lý do ngắn | SMS theo máy gửi: không có máy → "Chưa có máy gửi" (câu có sẵn), chưa biết → không báo; ghi chú chỉ nhận chữ; giờ chạy tiếp phải có thật | |
| 03 chữ trạng thái | `normalizeCampaignStatus` dùng chung; trạng thái lạ hiện nguyên chữ, rỗng hiện "Không rõ" (câu mới) | |
| 04 lịch | đọc ngày như bộ chạy (`parseNumberList`); "Mọi ngày trong tuần", "Mọi ngày trong tháng", "N ngày mỗi tháng" (câu mới); gộp ngày liền "1–14"; bỏ giờ dừng không có thật | |
| 05 đồng hồ | kho dòng tiến trình, lưu danh sách lần trước, "Hôm nay", đọc sẵn trang, số đếm Tổng quan đo bằng `monotonicNow()` | |
| 06 bảng lệnh | so động từ theo dấu khách gõ; gõ mỗi việc không có mục làm việc; tên khớp cả câu đứng trước việc; hàm thuần `buildPaletteItems` | gõ mỗi "tạm dừng" giờ ra "Không thấy kết quả…" (câu có sẵn) |

Bộ kiểm sửa theo (không phải lỗi app): một SĐT dán hai lần thì app giữ dòng đầu, chỉ so tên ở lần đầu; đếm cả số thứ hai và chữ số toàn khổ khi tìm "SĐT không có trong chữ dán"; bỏ dấu chỉ xét dấu tiếng Việt (U+0300–U+036F), giữ ký tự chọn kiểu emoji (U+FE0F) như app.
Bộ kiểm thêm: đáp án lịch đọc ngày như bộ chạy; SMS theo máy gửi; trạng thái lạ; 4 kiểu viết SĐT mới, 2 kiểu dòng mới, ngoặc trong tên, số máy bàn, 5.000 số một dòng; bảng lệnh xét cả danh sách; kho tiến trình vẽ ngay dòng đầu và máy chỉnh tiến giờ.

Kiểm lại sau khi sửa (cùng hạt giống của vòng 1): phần lõi 1, 2, 3 sạch (~950 nghìn – 1 triệu phép kiểm mỗi hạt giống); giao diện 1, 2 sạch; phần nền 1, 2, 3 sạch; 13 bài kiểm có sẵn đạt; typecheck hai phía và bản build đạt.

Thấy khi đọc code, bộ kiểm chưa bắt (chỉ ghi lại, chưa sửa):
1. Bảng lệnh giữ mục đang chọn theo vị trí; danh sách đổi khi đang mở (danh sách chiến dịch tải lại) thì Enter có thể làm việc trên chiến dịch khác.
2. Bảng lệnh ghi "mất đăng nhập" cho tài khoản SMS (cùng nguyên nhân lỗi 2).
3. Bảng lệnh hiện "Tạm dừng: null" khi chiến dịch không có tên.
4. Dòng chiến dịch tạm dừng dùng lý do "Vì sao chưa chạy?" để hiện "Bị dừng", còn ô "Cần xử lý" dùng ghi chú chiến dịch: hai nơi có thể lệch.
5. Lịch hẹn năm xa ("9999") hiện "Chạy lúc 06:59 01/01", không có năm.
6. Ô dán link nhóm / UID lấy số đầu tiên từ 5 chữ số ("Hội 12345 thành viên 123456789012345" lấy 12345); số thứ tự đầu dòng còn trong tên với UID / email.
7. Ô dán quá 10.000 dòng báo số dòng sai là 0 dù có dòng không nhận ra.
8. Thông báo nhỏ bị đẩy ra khỏi danh sách vẫn giữ hẹn giờ tới khi hết (vô hại).
9. Xoá khung tiến trình không huỷ hẹn giờ vẽ (vô hại).
10. Hẹn giờ đọc lại trang chiến dịch (`campaignPageDueAt`) dùng giờ máy: có từ trước nhánh này.

## Vòng 2 (16/12)

Phần lõi hạt giống 4, 5, 6 × 4.000 (~1 triệu phép kiểm mỗi hạt giống); giao diện 3, 4; phần nền 4, 5, 6 × 400.

| # | Lỗi | Ví dụ | Sửa |
|---|---|---|---|
| 8 | Ô dán: tên có emoji cờ mà SĐT nằm trong hai lớp ngoặc thì tên còn "(" | "Hội Bánh 🇻🇳 ((+84) 901000021)" → tên "Hội Bánh 🇻🇳 (" | `dropStrayBrackets` đếm vị trí theo UTF-16 ở cả hai chỗ (trước đó một chỗ đếm theo ký tự, emoji làm lệch) |

Không phải lỗi app: bảng lệnh có hai chiến dịch "Đá cắt" trông giống hệt, một tên lưu dấu tách rời (NFD), một dựng sẵn (NFC); app hiện cả hai đúng, bộ kiểm so chuỗi chặt quá (đã so theo NFC).

Kiểm lại sau khi sửa: phần lõi 1–6, giao diện 1–4 sạch; 4 bài kiểm ô dán / lý do / dòng / bảng lệnh đạt; typecheck giao diện đạt.

## Vòng 3 (16/12)

Mẫu data thật mới: 1.500 chiến dịch khác lấy ngẫu nhiên từ DB (chỉ đọc, tạo trong 120 ngày, 110 trùng mẫu cũ), kèm đủ trường tài khoản (máy gửi SMS thật). Phần lõi hạt giống 7, 8, 9 × 4.000 sạch; phần nền 7, 8, 9 × 400 sạch; giao diện 5 sạch, 6 có lỗi:

| # | Lỗi | Ví dụ | Sửa |
|---|---|---|---|
| 9 | Ô "Cần xử lý" ghép ghi chú vào mọi lý do, kể cả lý do không lấy từ ghi chú; ghi chú không phải chữ làm lỗi cả thẻ | "Mất đăng nhập: ⏳ Đạt giới hạn trong ngày, chạy tiếp vào ngày 16/12 (LIM01)" | chỉ ghép ghi chú khi lý do lấy từ ghi chú ("Đã bị dừng, xem lý do: …"), lý do khác kèm tên tài khoản; đọc ghi chú bằng `campaignNoteText` |

Không sửa ở giao diện (ghi lại): ghi chú do bộ chạy cũ ghi có chữ kỹ thuật ("Dừng sau 5 data lỗi/thất bại liên tiếp (ngưỡng 4): waitForSelector timeout: //*[@role='dialog']…"), giao diện hiện nguyên như giao diện cũ.
Bộ kiểm: thẻ "Hôm nay" chỉ xét phần giao diện tự dựng (bỏ ghi chú khi kiểm chữ hỏng), thêm kiểm lý do không lấy từ ghi chú thì không ghép ghi chú.

Kiểm lại sau khi sửa: giao diện 1–6 sạch; 4 bài kiểm giao diện có sẵn đạt; typecheck giao diện đạt.
Vòng 1–3 đều tìm ra lỗi, nên chưa có vòng sạch nào.
