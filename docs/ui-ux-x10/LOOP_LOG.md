# Vòng kiểm thử phương án tốc độ và giao diện (docs/UI_UX_SPEED_PLAN.md)

Bắt đầu 16/12/2026, nhánh `claude/ui-ux-x10-dev3-loop`, đổi tên `akaagent_v2` ngày 16/12 rồi `dev_v2` ngày 17/12 (mốc trước vòng lặp: `2216cc181`).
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

## Vòng 4 (16/12): sạch

Phần lõi hạt giống 10, 11 (mẫu chiến dịch mới) và 12 (mẫu cũ) × 4.000; phần nền 10, 11, 12 × 400; giao diện 7, 8 (mẫu mới), 9 (mẫu cũ). Không có lỗi.

## Vòng 5 (16/12)

Mẫu tên + SĐT thật mới: 4.000 dòng data lấy ngẫu nhiên từ DB (chỉ đọc), có nhiều tên bắt đầu bằng số (tên kiểu ghi chú CRM: "1322", "1/1/2024 Vw …", "29/05 Anh …"). Phần lõi hạt giống 13, 14, 15 × 5.000; phần nền 13, 14, 15 sạch; giao diện 10, 11 sạch.

| # | Lỗi | Ví dụ (SĐT đã thay giả) | Sửa |
|---|---|---|---|
| 10 | Mẩu số của tên dính vào cụm SĐT làm mất SĐT / cắt tên | "1. 0850 001 007 1/1/2024 Vw…" → mất SĐT; "0084930001013 / 0340.001.001 29/05 Anh…" → mất SĐT thứ hai, tên "05 Anh…" | mẩu số thừa ở cuối cụm (≤ 6 chữ số, cách SĐT bằng khoảng trắng) ở lại làm tên; chọn cách chia nhiều SĐT nhất, rồi nhiều số viết kiểu 0… / 84… nhất, rồi ít số thừa nhất |
| 11 | Số thứ tự trước tên bắt đầu bằng số không được bỏ | "21 - 1/1/2024 …", "7. 18/07/2024 …", "8) 17/06/2026 …" → tên còn "21 - ", "7. ", "8 " | `NAME_NUMBERING` nhận số thứ tự có khoảng trắng rồi tới số; số dính liền sau dấu ("1.5 sao", "2:30", "1.1.2024", "12-05") vẫn là tên |

Phương án: agent mô hình cao hơn viết (`docs/ui-ux-x10/fixes/07_o_dan_ten_co_so.md`). Em làm phần A và B; phần C (số trần đầu dòng không có dấu là tên hay số thứ tự) giữ như cũ là số thứ tự, chờ anh quyết:
- "1322 (0370 001 002)", "1322 0909123456", "1322⇥0909123456" → tên rỗng (tên khách thật là "1322" thì mất).
- Nếu đổi thành "là tên khi dòng không còn chữ nào khác", thì bảng Excel hai cột STT + SĐT (không có cột tên) ra tên "1", "2", "3"… và có thể lọt vào lời chào.
Bộ kiểm ghi đáp án theo cách hiện tại cho ba mẫu đó.

Hành vi đổi kèm theo: "0909 123 456 7" (thừa một số, cách bằng dấu cách) trước bị báo sai, nay nhận SĐT 0909123456, tên "7".

Kiểm lại sau khi sửa: phần lõi 1–15 (3 mẫu data) sạch; giao diện 1–11 sạch; 13 bài kiểm có sẵn đạt (bài ô dán thêm mục 8, 22 dòng); typecheck hai phía đạt.
Vòng 5 có lỗi nên đếm lại từ vòng 6.

## Vòng 6 (16/12): sạch

Phần lõi hạt giống 16 (mẫu 3), 17 (mẫu 2), 18 (mẫu 1) × 5.000; phần nền 16, 17, 18; giao diện 12, 13, 14. Không có lỗi.

## Vòng 7 (16/12): sạch

Mẫu data thật thứ tư: 4.000 dòng tên + SĐT khác (lấy mẫu ngẫu nhiên lại), 597 ghi chú chiến dịch khác nhau kèm trạng thái (85 ghi chú chưa có ở mẫu cũ). Phần lõi hạt giống 19, 20, 21 × 5.000; phần nền 19, 20, 21; giao diện 15, 16, 17. Không có lỗi.

## Vòng 8 (16/12): sạch

Cỡ mẫu lớn hơn, trộn cả bốn mẫu data: phần lõi hạt giống 22–25 × 8.000 (1,0–1,2 triệu phép kiểm mỗi hạt giống); phần nền 22, 23, 24 × 800 (~28 nghìn phép kiểm mỗi hạt giống); giao diện 18–21. Không có lỗi.

Vòng 6, 7, 8 sạch liền: dừng vòng lặp tự động. Bản build cuối (sau mọi bản sửa) dựng được.

## Vòng 9 (16/12): lỗi

Chạy lại giao diện với tổ hợp hạt giống / mẫu data chưa dùng (hạt giống 7 trên mẫu 1).

| # | Lỗi | Ví dụ | Sửa |
|---|---|---|---|
| 12 | Cột Tiến độ làm dòng chiến dịch tràn ngang ở cửa sổ 1024px | ca sai cố ý "1000000000/1000000000" tràn 57px; số thật lớn ("12345/64000") cạnh "Tạm dừng" cũng vượt cột 116px | số xuống dòng dưới chữ trạng thái khi cột hẹp, số quá dài cắt "…" (`fixes/08_tien_do_tran_ngang.md`) |

Kiểm lại sau khi sửa: giao diện 25 mẫu (hạt giống 1–24 trên cả bốn mẫu data) sạch; 3 bài kiểm giao diện có sẵn đạt.

## Vòng 10–12 (16/12)

Phần lõi hạt giống 26–35 × 5.000 (0,95–1,17 triệu phép kiểm mỗi hạt giống), phần nền 26–32, giao diện 25–36 trên cả bốn mẫu data: không có lỗi app.
Bộ kiểm bắt nhầm hai lần ở thẻ "Hôm nay": tên chiến dịch thật của khách có link ("… https://zalo.me/g/…"); bộ kiểm thẻ chưa bỏ qua tên khách tự đặt như bộ kiểm dòng. Đã sửa bộ kiểm, chạy lại 12 mẫu giao diện: sạch.

### Bấm thử bằng Codex (Computer Use) trên màn hình Mac mini

App thật cần đăng nhập tài khoản thật (production); anh ở ngoài nên không đăng nhập được, và em không tạo tài khoản mật khẩu "123" trên hệ thống thật. Thay vào đó: cả app (App.tsx thật, màn đăng nhập, trang Chiến dịch, Tạo nhanh, bảng lệnh) chạy với máy chủ giả trong trang, không mạng (`run-pool-ui.cjs --build-only <thư mục> --app full`); tài khoản `test` / `123` chỉ có ở máy chủ giả; 100 chiến dịch thật đã che tên chiến dịch, tài khoản, số trong ghi chú. Cửa sổ chạy bằng bản Electron đổi tên (akaAgentThu) vì máy có Electron của dự án khác cùng mã ứng dụng.

Lượt 1: Codex đọc đúng trang Chiến dịch (menu, thẻ Hôm nay, 9 việc Cần xử lý kèm nút, hàng tài khoản, 8 dòng đầu; không có "null", "undefined", chữ chồng). Dừng ở bảng lệnh vì công cụ của Codex gõ rơi dấu tiếng Việt ("báo cáo" → "bo co") rồi báo lỗi `input_required` (lỗi của công cụ, không phải app).

| # | Lỗi | Ví dụ | Sửa |
|---|---|---|---|
| 13 | Nút "Tạo chiến dịch" ghi "(Ctrl N)" trên máy Mac, trong khi ô tìm ghi "⌘ K" và chân bảng lệnh ghi "⌘N" | chữ gợi ý của nút | `CREATE_KEY_LABEL` theo máy (`fixes/09_nhan_phim_tat_mac.md`); bộ kiểm thêm `ui.shortcutLabel` |

Vòng 10 có lỗi app (lỗi 13, do Codex bắt) nên đếm lại từ vòng 13.

## Vòng 13 (16/12): lỗi

Phần lõi hạt giống 40–49, phần nền 40–45, giao diện 40–51. Một lỗi ở hạt giống 49 (mẫu data 3):

| # | Lỗi | Ví dụ | Sửa |
|---|---|---|---|
| 14 | Ô dán: số thứ tự đầu dòng bị lấy làm tên khi SĐT viết kiểu +84 | "1322 (+84 900 001 008)" ra tên "1322" (cùng dòng viết "0370 001 002" ra tên rỗng); "12. (+84 900 001 008)" ra tên "12" | phần trước cụm SĐT đầu tiên chỉ là số thứ tự thì bỏ, trừ "1322:" và dòng đã bỏ cột STT bằng tab (`fixes/10_so_thu_tu_so_84.md`) |

Chạy lại sau khi sửa: lần đầu hỏng 2 mẫu cũ (hạt giống 22, 26: "8⇥1322⇥0944…", cột "1322" là tên sau khi đã bỏ cột STT), sửa tiếp; lần hai 34 mẫu phần lõi cũ (hạt giống 13–35, 40–49) sạch; bài kiểm ô dán thêm 10 ca (bản cũ hỏng 3), bài kiểm Tạo nhanh đạt.

## Vòng 14–16 (16/12): sạch

| Vòng | Phần lõi (× 5.000) | Phần nền (× 500) | Giao diện |
|---|---|---|---|
| 14 | hạt giống 60–63, 0,97–1,16 triệu phép kiểm mỗi hạt giống, 0 lỗi | 60, 61: 0 lỗi | 60–63 trên bốn mẫu data: 0 lỗi |
| 15 | 70–73: 0 lỗi | 70, 71: 0 lỗi | 70–73: 0 lỗi |
| 16 | 80–83: 0 lỗi | 80, 81: 0 lỗi | 80–83: 0 lỗi |

### Bấm thử bằng Codex lần 2, lần 3

Lần 2 (gõ chữ không dấu): công cụ của Codex chặn cả việc gõ chữ không dấu vào app này (`input_required`), phím tắt thì chạy (⌘K mở bảng lệnh, nút "Tạo chiến dịch" đã ghi "(⌘N)"). Lần 3 chỉ dùng chuột và phím tắt; danh sách khách giả chép sẵn vào bộ nhớ tạm để dán. Các câu gõ trong bảng lệnh em tự kiểm qua CDP: "bao cao" / "báo cáo" ra "Báo cáo"; "dung" không ra lệnh tạm dừng; "tam dung uu dai" ra "Tạm dừng: Ưu đãi …"; "form day du" ra "Tạo chiến dịch bằng form đầy đủ".

Lần 3 (16/12, chỉ chuột + phím tắt): Codex làm hết 7 bước trên màn hình thật, không lỗi công cụ, không hộp lỗi app.
- Đạt: ⌘K mở / mũi tên / Esc đóng bảng lệnh; ⌘N mở Tạo nhanh, chọn "Zalo: nhắn theo SĐT", dán 5 dòng giả (⌘V) ra "5 khách dùng được"; bấm "Chạy chiến dịch" khi chưa có nội dung ra "Còn 2 chỗ cần sửa trước khi chạy", bấm mục thì cuộn tới ô nội dung; Esc hỏi "Đóng form tạo chiến dịch?", "Bỏ nháp" đóng form; mở chi tiết chiến dịch; Tạm dừng + "Hoàn tác" (bản giả ghi đúng hai lần đổi trạng thái); lọc "Cần xử lý" ra đúng 9 chiến dịch; đổi qua giao diện cũ rồi về giao diện mới.
- Form đầy đủ báo "Cấu hình hiển thị không hợp lệ." / "Chưa có hành động cho nền tảng này": lỗ của bản giả (thiếu `getCampaignTypeVisibility`), không phải lỗi app. Đã thêm vào `pool-handlers.ts`; mở lại qua CDP: đủ danh sách hành động, không còn chữ lỗi.
- Đúng thiết kế, không sửa: Esc không đóng form đầy đủ và khung chi tiết (phương án: form không đăng ký Esc để khỏi mất phần đang nhập); ghi chú "⏳ Zalo chặn…" mất sau Tạm dừng + Hoàn tác (đổi trạng thái xoá ghi chú như DB thật, bộ chạy ghi lại ở lượt sau).

### Ghi lại, không sửa (tìm khi xem, bộ kiểm chưa bắt)

- Tạo nhanh: tiêu đề khung là "Tạo chiến dịch", còn bảng lệnh gọi là "Tạo nhanh" (Codex lần 3).
- Bảng lệnh: gõ "tao nhanh" không ra lệnh "Tạo chiến dịch" dù lệnh hiện chữ "Tạo nhanh" bên cạnh (từ khoá của lệnh tạo chỉ có "tao them chien dich moi", không gồm chữ phụ).

## Rà giao diện mới đủ chức năng như giao diện cũ (16/12, đọc code)

So trang Chiến dịch giao diện mới với giao diện cũ và với code gốc trước đợt tối ưu (`dev_3`, cha của `2216cc181`):

| Phần | Kết quả |
|---|---|
| Đầu trang | đủ: Quản lý hành động, Làm mới, Tạo chiến dịch (+ form đầy đủ, Agent), Đăng tin BĐS; lọc (trạng thái, bộ lọc, thời gian), sắp xếp, chuyển trang (hiện khi > 100 chiến dịch) |
| Menu thao tác của chiến dịch | dùng chung cho hai giao diện; có đủ 17 mục của menu gốc (Dừng / Tiếp tục, Xem, Sửa, Nhân bản, Lấy mã, Giới hạn gửi, Nội dung + media, Tắt Google Sheet, Thêm data, Dừng / nhận lại data nhóm, Báo cáo, Đăng nhập lại Zalo, Thông tin tài khoản, Hành động của tài khoản, Lịch sử chạy, Xoá), thêm "Vì sao chưa chạy?" và "Hỏi đáp" |
| Chi tiết chiến dịch | đủ 18 tab của bản gốc (gom 5 nhóm), thêm "Tổng quan" |
| Chọn nhiều chiến dịch | thanh Tiếp tục / Tạm dừng / Xoá dùng chung |
| Tài khoản | hàng tài khoản; "+N tài khoản khác" mở đúng khung tài khoản của giao diện cũ |
| Tiến trình / Trợ lý | đủ hai thẻ, lọc tài khoản, xoá dòng; thêm "Chỉ lỗi" |
| Menu trái | gom nhóm; mục chưa xếp nhóm hiện ở "Khác", không sót trang nào |
| Cột của bảng cũ | thông tin chuyển chỗ: tài khoản + đăng nhập ở dòng phụ và hàng tài khoản; Nhóm data và nút dừng / nhận data trong menu; giới hạn lượt chi tiết ở tab "Hành động" |

Giao diện cũ vẫn còn nguyên ("Dùng giao diện cũ" ở menu tài khoản).

Bộ kiểm: giao diện chạy xen kẽ như Windows (hạt giống chẵn: "Ctrl K", "Ctrl N") và Mac (lẻ); trước đó mọi vòng sau lỗi 13 chỉ kiểm như Mac. Hạt giống 90–93: sạch.

## Số điện thoại trong bài kiểm (16/12, trước khi đẩy GitHub)

16 số điện thoại trong bài kiểm ô dán, tài liệu lỗi và hai dòng chú thích của `src/shared/quickPaste.ts` lấy từ mẫu data khách thật. Trước khi đẩy, em viết lại lịch sử 19 commit để thay chúng bằng số giả cùng dạng (giữ đầu số nhà mạng, độ dài, dấu cách / chấm / ngoặc, chữ số toàn khổ), nên mã commit trong bảng trên đã đổi theo. Bài kiểm ô dán, phần lõi (hạt giống 100–101) và typecheck chạy lại đều đạt. Nhánh trước khi che giữ ở máy: `backup/ui-ux-x10-dev3-loop-truoc-che-so` (không đẩy).

## Kết quả

Dừng sau vòng 16: vòng 14, 15, 16 sạch liền (lần trước dừng ở vòng 8, mẫu mới ở vòng 9, 10, 13 lại tìm thêm lỗi).

| | |
|---|---|
| Lỗi tìm ra và đã sửa | 14: vòng 1: 7, vòng 2: 1, vòng 3: 1, vòng 5: 2, vòng 9: 1 (cột Tiến độ tràn ngang ở cửa sổ 1024px), vòng 10: 1 (Codex trên màn hình thật: nút ghi "Ctrl N" trên Mac), vòng 13: 1 (ô dán, số thứ tự trước SĐT kiểu +84). Đều ở giao diện / `src/shared`, không sửa tiến trình chính, không đổi DB |
| Mốc git | `2ae461727`, `bf5b0154e`, `0ceb4a438`, `b3ee684d9`, `9988dd44d`, `2f1dbd879`, `7c7a10223` (bản sửa); `f6267bd33`, `dcb64e8e4` (cửa sổ thử, bản giả); các mốc nhật ký |
| Bấm thử trên màn hình thật | Codex (Computer Use) trên bản chạy thử cả app (App.tsx thật, máy chủ giả trong trang, tài khoản `test` / `123` chỉ có ở đó, 100 chiến dịch thật đã che): lần 3 làm hết 7 bước, tìm 1 lỗi app (lỗi 13) và 1 lỗ của bản giả |
| Câu mới cho khách | "Không rõ" (trạng thái lạ / rỗng), "Mọi ngày trong tuần", "Mọi ngày trong tháng", "N ngày mỗi tháng"; dùng lại "Chưa có máy gửi" |
| Số trần đầu dòng ("1322 0909…") | giữ là số thứ tự, tên để trống (16/12 anh để em quyết vì là khách dán; mẫu 77.840 dòng data thật chỉ 77 dòng (0,1%) có tên toàn số 1–4 chữ số) |
| Chưa làm | chạy app thật đăng nhập tài khoản thật (production): anh ở ngoài, em không nhập mật khẩu thật và không tạo tài khoản mật khẩu "123" trên hệ thống thật |

Thấy khi đọc code, bộ kiểm chưa bắt (chỉ ghi, chưa sửa), thêm vào danh sách vòng 1:
11. Ô dán: "0909123456 18.07.2024 Lan" (ngày viết bằng dấu chấm đứng ngay sau SĐT) và "100. 1322 0909123456" vẫn bị báo sai như trước.

## Kiểm đối chiếu Web và menu Hành động (16/12, anh: "Kiểm thử xem đúng chưa / Menu tối ưu hóa chưa")

Bài mới `scripts/ui-speed-loop/web-parity.cjs`: chạy `runStatusView.ts` thật của WebApp và `campaignRowView` của Desktop trên data mẫu cộng data sai lệch cố ý (trạng thái viết hoa / thừa dấu cách / tổ hợp dấu kiểu NFD / lạ, ghi chú rỗng / toàn khoảng trắng, trạng thái đăng nhập viết khác), so màu, chữ, nút dừng / chạy tiếp, ghi chú; bài hỏng khi luật nút của Web đổi. Hạt giống 1–6, 0 lỗi; khác có chủ ý: "Bị dừng" (đỏ đậm), "Đang kẹt", trạng thái lạ ghi "Không rõ".

| Lỗi tìm ra | Sửa |
|---|---|
| Trạng thái kiểu NFD ("tạm dừng" tổ hợp dấu) thành xám, mất nút chạy tiếp | `normalizeCampaignStatus` chuẩn hoá NFC |
| Chiến dịch hoàn thành mà có ghi chú (vd "Chiến dịch đã hết ngày kết thúc"): Web hiện, Desktop ẩn | Desktop hiện ghi chú màu nhạt |
| Trạng thái đăng nhập viết khác hoa thường / dấu: Desktop báo nhầm "Mất đăng nhập" | `normalizeLoginStatus` (NFC, bỏ khoảng trắng, chữ thường) |

Menu Hành động của dòng: đủ mục của Web và thêm (Vì sao chưa chạy?, Hỏi đáp, nhóm data, Google Sheet), gom 6 nhóm.

| | Trước | Sau |
|---|---|---|
| Menu ở laptop 1280×720 | lăn bên trong (13–14 mục, 541–590px) ở mọi dòng; 1440×900 và 1920×1080 cũng lăn ở dòng đầu | dời lên / xuống cho vừa màn, không lăn ở cả ba cỡ |
| Bàn phím | mũi tên không vào menu; Esc / Tab để mất chỗ đang chọn | Enter mở và chọn mục đầu; mũi tên / Home / End (vòng lại), bỏ qua mục bị khoá; Tab / Esc đóng và trả về nút Hành động |
| Mở bằng chuột sau khi dùng bàn phím | mục đầu có viền chọn | không viền, mũi tên vẫn dùng được |

Danh sách ở laptop 1280 / 1366 khi mở khung Tiến trình (danh sách rộng 606–800px): trước đó thẻ ba tầng (trung bình 220px / dòng, thấy khoảng 1 chiến dịch); nay bảng 4 cột như kiểu gọn của Web (Web dùng ở 680–945px): trung bình 111px, cao nhất 160px, không ô đè, không tràn ngang ở 606 / 610 / 614 / 692 / 792 / 800px. Thẻ ba tầng chỉ dưới 600px. Bài trang Chiến dịch thêm nhóm `ui.four.*` ở 1280×720, cuộn qua cả 100 dòng; nới `ui.narrow.height` 300 → 320px (thẻ có tên 2 dòng + ghi chú 2 dòng + nút "Mở trình duyệt" cao 304px, hạt giống 120).

Chạy lại: `run-pool-ui` hạt giống 113–122 (2 bộ data) 0 lỗi; `fuzz-pure` 101–103, 123 0 lỗi; `run-new-layout-smoke` 13 nhóm; `run-ui-speed-smoke` 10; `run-quick-create-smoke` 12; `command-palette-smoke`, `row-view-smoke`, `short-reason-smoke` đạt; typecheck sạch. `run-campaign-run-report-ui-smoke.cjs` hỏng sẵn (bản giả `xlsx` thiếu `SSF`, như `run-campaign-data-sort-ui-smoke.cjs`), không do thay đổi này.

Menu trái (chỉ đo, chưa sửa): danh sách mục cao 692px; cửa sổ 1280×720 thấy tới "Media" (485px), 1366×768 533px, 1440×900 665px; các mục Tự động hoá trở xuống phải lăn.

## Khung tài khoản bên trái như Web (16/12/2026)

Anh yêu cầu: khung tài khoản tương tự Web, mặc định hiện, khách ẩn / hiện và kéo thu hẹp được; "Giữ bộ lọc - sắp xếp tài khoản như bản chính đang dùng". Lấy từ Web phần khung (cột trái, ẩn / hiện, kéo bề rộng, bấm tài khoản để lọc chiến dịch, nút "Tài khoản N ▶ n đang chạy…" khi ẩn); tìm kiếm, Lọc, Sắp xếp và nhóm theo loại giữ nguyên. Thay hàng nút tài khoản + bảng nổi cũ.

| Cửa sổ | Khung tài khoản | Danh sách | Khung phải |
|---|---|---|---|
| 1000 / 1100 | đang đóng, bấm nút thì mở đè lên danh sách | 472 / 572 | 300 |
| 1180 | 210 | 438 | 300 |
| 1280 | 210 | 538 | 300 |
| 1366 / 1400 / 1440 | 214 / 248 / 250 | 620 | 300–338 |
| 1920 | 250 | 1058 | 380 |

Lỗi tìm ra khi làm và đã sửa: khung chi tiết bị cắt mép phải ở cửa sổ dưới ~1180px (cột danh sách tối thiểu 420 + khung 62% rộng hơn trang); menu ⋮ của tài khoản cuối khung lật lên che nút; laptop 1280px danh sách còn 538px rơi về thẻ ba tầng (nay bảng bốn cột tới 521px, nút Hành động chỉ còn biểu tượng). `run-pool-ui` đo cả dòng chưa vẽ ở 1024px nên báo oan, nay cuộn qua danh sách rồi mới đo. `run-account-list-view-ui-smoke.cjs` hỏng sẵn trên `dev_3` (đọc ô tìm trước khi trang dựng lại xong), đã sửa chỗ chờ.

Kiểm: `run-pool-ui` hạt giống 130–133 (2 bộ data) 0 lỗi; `run-new-layout-smoke` 13 nhóm (khung tài khoản là một nhóm riêng); `run-quick-create-smoke` 12; `run-ui-speed-smoke` 10; `account-list-view-smoke` 12; `run-account-list-view-ui-smoke` 11; `run-account-sites-ui-smoke` 9; cả app với máy chủ giả: ẩn / hiện, sang trang khác rồi quay lại, mở lại app. Giao diện cũ: 707 phần tử của trang Chiến dịch trùng vị trí, cỡ, màu với trước khi sửa. Chưa chạy với tài khoản thật.

## Khung bên phải như Web (16/12/2026)

Anh yêu cầu (kèm 2 ảnh chụp Web): khung thông tin chiến dịch tương tự Web, thu nhỏ / mở rộng được, ba tab ngang hàng. Tên và thứ tự lấy theo Web: Chi tiết · Tiến trình · Trợ lý.

| | Trước | Sau |
|---|---|---|
| Chi tiết và Tiến trình / Trợ lý | hai khung thay chỗ nhau, phải bấm Đóng mới về Tiến trình | ba mục trên một hàng, bấm qua lại, giữ nguyên tab con, bộ lọc và chỗ đang cuộn, không đọc lại |
| Mở rộng | chỉ có ở khung chi tiết | cả ba mục |
| Thu gọn | không có | còn dải 72px gồm ba nút có chữ, danh sách rộng thêm, máy nhớ |
| Có dòng mới / Trợ lý trả lời khi đang xem mục khác | không báo | chấm ở mục đó, khung không tự mở |
| Mở thông tin một tài khoản khác khi đang chọn chiến dịch | đầu khung vẫn mang tên và các mục của chiến dịch đang chọn | mang tên tài khoản, có nút "Quay lại chiến dịch …" |
| Thanh lọc Kết quả / Data khi khung hẹp | mỗi ô một hàng (cao ~330px ở cửa sổ 1180) | chia cột đều, ô tìm một hàng (~190px) |
| 5 nhóm của Chi tiết ở khung 316–338px | "Nhật ký" rơi xuống hàng hai | một hàng |

Kiểm: `run-new-layout-smoke` 15 nhóm (thêm khung phải và hỏi Trợ lý); đo 135 trạng thái (cửa sổ 1000–2560px × mục × mở rộng / thu gọn / kéo rộng hai khung, có chấm báo) 0 lỗi tràn hay cắt nút; `run-pool-ui` hạt giống 140–142 0 lỗi; `run-quick-create-smoke` 12; `run-ui-speed-smoke` 10; `command-palette-smoke`, `row-view-smoke`, `scripts/ui-speed/*`, `account-list-view-smoke`, `run-account-list-view-ui-smoke`, `run-account-sites-ui-smoke` đạt; typecheck sạch. Giao diện cũ: 935 phần tử giống hệt trước / sau. Chưa chạy với tài khoản thật.

## Thử khung bên phải bằng tay trong cửa sổ app (16/12/2026)

Anh yêu cầu: "Mở app thật và test trực tiếp. Xem luồng có hoạt động đúng như vậy hay không", dùng tài khoản test. Cửa sổ thử chạy cả app (màn đăng nhập, App.tsx) với máy chủ giả trong trang, tài khoản `test` / `123`, data mẫu đã che; bấm chuột và gõ phím thật qua CDP. Máy chủ giả thêm Hỏi đáp (trả lời sau 8 giây) và dòng tiến trình mỗi 5 giây.

| Luồng | Kết quả |
|---|---|
| Mở lại app: khung nhớ thu gọn | đạt |
| Thu gọn, có dòng mới: chấm ở nút Tiến trình, khung không tự mở | đạt |
| Bấm chiến dịch khi đang thu gọn: mở Chi tiết, nhóm Kết quả / Kết quả chạy, lần mở app sau vẫn thu gọn | đạt |
| Bấm một chiến dịch giữa danh sách | **lỗi 1**: danh sách nhảy về đầu, dòng vừa bấm trôi khỏi màn (có từ trước, cả giao diện cũ) |
| Bấm chiến dịch khi khung đang thu gọn / hẹp: khung rộng ra, danh sách hẹp lại | **lỗi 2**: dòng vừa bấm bị đẩy xuống dưới đáy |
| Mở rộng ở Chi tiết, đổi sang Tiến trình vẫn mở rộng, Thu nhỏ, bấm lại dòng để bỏ chọn | đạt |
| Hỏi đáp từ dòng: khung tự mở Trợ lý, chấm chờ trả lời, câu trả lời về thì chấm "có kết quả mới" | đạt |
| Xem câu trả lời | **lỗi 3**: chấm "có kết quả mới" ở nút Trợ lý và nút Hỏi đáp trên dòng không tắt |
| Nút nổi Trợ lý aka ở góc dưới phải | **lỗi 4**: che nút Gửi của Trợ lý và nút chuyển trang cuối bảng Chi tiết |
| Hỏi tiếp bằng Enter, sang Tiến trình chờ, quay lại đọc | đạt sau khi sửa lỗi 3 |
| Bấm đúp tài khoản ở khung trái: Thông tin tài khoản, nút "Quay lại chiến dịch …" | đạt (trang thử thiếu IPC `getAccountActionOverview`, đã thêm vào trang thử) |
| Cửa sổ 1180×760, 1280×800, 1920×1080 | không tràn ngang, ba mục một hàng |
| Bàn phím: Tab giữa các nút, Enter / Space mở rộng, thu nhỏ, thu gọn, mở lại; con trỏ chuyển đúng nút | đạt |

Nguyên nhân và cách sửa:
1. Đổi chiến dịch đang chọn làm khoá câu hỏi trang đổi, kho chiến dịch bỏ qua lần đọc lại nhưng cập nhật mốc sau lần vẽ, nên danh sách bị gỡ một khung hình và vùng cuộn về 0. Nay chỉ coi danh sách là "đang tải" khi bộ lọc / trang / nháp đổi (`campaignListPending` ở `CampaignPanel.tsx`).
2. Khi chiến dịch đang hiện chi tiết đổi, cuộn danh sách vừa đủ để dòng đó hiện trọn. Không dùng `scrollIntoView`: lệnh này cuộn cả khung gốc của app (bài kiểm bắt được cả trang dịch lên 25px).
3. `refresh()` của bộ theo dõi chấm báo (`src/shared/aiChat.ts`, chép từ WebApp, không sửa) trả lượt đọc đang dở nếu có, nên đánh dấu đã đọc trong lúc đó nhận dữ liệu cũ, và không còn câu chờ thì không có lượt đọc nào sau đó. `refreshAiChatAttention` (aiChatStore.ts) đếm số lượt đọc đã mở; lượt trả về bắt đầu trước thay đổi thì đọc thêm một lượt.
4. Khi nút nổi ở vị trí mặc định, chừa 72px bên phải ô gõ câu hỏi và 64px cuối vùng cuộn của Chi tiết / Tiến trình trong khung phải.

Bài kiểm: `run-new-layout-smoke` thêm ca chấm Trợ lý tắt sau khi đọc (máy chủ giả trả lời chậm 600 ms; bỏ bản sửa 3 thì hỏng), sửa hai chỗ bài kiểm vô tình dựa vào lỗi 1 (cuộn tới dòng trước khi mở menu); `run-pool-ui` thêm ca bấm dòng giữa danh sách ở laptop 1280px (bỏ bản sửa 1 thì hỏng) và kiểm không khung nào ngoài danh sách bị cuộn. Kết quả: `run-new-layout-smoke` 15 nhóm đạt, `run-pool-ui` hạt giống 150–151 0 lỗi, typecheck sạch, giao diện cũ giống hệt trước khi sửa.

Thấy mà chưa sửa: thanh tab trạng thái bị cắt khi khung phải rộng ra 538px (cuộn ngang được, có từ khi khung tự nới); bảng Kết quả chạy khi mở rộng có thanh cuộn ngang; sau khi bấm đúp tài khoản còn một dấu chọn chữ trong thẻ tài khoản; tiêu đề "Thông tin tài khoản" lặp hai lần trong khung.

### Codex bấm lại cùng luồng trên cửa sổ chạy thử (16/12/2026)

Anh chọn cho Codex điều khiển máy tính trên cửa sổ chạy thử (data mẫu đã che). Codex làm 14 bước trong 5 phút, 35 lệnh công cụ đạt, 1 lệnh lỗi (`keyNotFound("Space")`: công cụ của Codex không có phím Space; Space đã thử qua CDP ở trên, chạy đúng). Đối chiếu dữ liệu gốc của công cụ (`codex_tool_calls.py`):

- Bốn lỗi đã sửa đều đạt: bấm dòng sát đáy và giữa danh sách thì danh sách không nhảy, dòng hiện trọn; đọc câu trả lời thì chấm đỏ ở nút Trợ lý và nút Hỏi đáp trên dòng tắt; nút tròn không che nút Gửi và nút chuyển trang.
- Thu gọn, Mở rộng / Thu nhỏ, bàn phím (Tab, Enter), Thông tin tài khoản: đạt.
- Codex báo dòng chiến dịch "mất màu chọn" sau khi sang Tiến trình rồi Thu nhỏ: đúng thiết kế (dòng chỉ tô khi khung đang hiện Chi tiết của nó, `selected={selectedCampaignId === campaign.id && detailPaneShown}`).
- Codex báo ghi chú lặp "Dừng sau 4 data lỗi liên tiếp: …" ở một chiến dịch Hoàn thành: là data sai lệch cố ý do bài kiểm chèn vào (hạt giống 150), app hiện nguyên ghi chú như thiết kế.
- Bấm đúp tài khoản (lần bấm đầu lọc danh sách theo tài khoản đó) rồi bấm "Quay lại chiến dịch …": khung về chiến dịch cũ nhưng danh sách vẫn lọc theo tài khoản, chiến dịch đang xem không có trong danh sách. Anh chốt theo đề xuất: nút trả bộ lọc về như trước lúc bấm đúp (không giữ, cũng không bỏ hết lọc), rồi đưa dòng của chiến dịch vào tầm nhìn; khách tự đổi bộ lọc trong lúc xem thông tin thì giữ lựa chọn đó. Đã sửa (`AccountPanel` ghi bộ lọc trước lần bấm đầu, `CampaignPage` chuyển theo yêu cầu mở thông tin, `CampaignPanel` trả lại khi bấm nút). Khi đưa dòng vào tầm nhìn sau lúc danh sách vẽ lại phải kiểm thêm vài khung hình: dòng dùng `content-visibility: auto`, dòng mới vẽ tạm cao 92px, khung hình sau mới có chiều cao thật và đẩy dòng đang xem xuống.
- Kiểm: bài `run-new-layout-smoke` thêm 3 ca (từ Tất cả chiến dịch; từ bộ lọc Zalo Hoa; khách tự bấm Tất cả trong lúc xem thông tin), bỏ bước trả bộ lọc thì bài hỏng; `run-pool-ui` hạt giống 150 / 151 1066 / 1068 phép kiểm, 0 lỗi; giao diện cũ so với bản trước 0 dòng khác; bấm thử trong cửa sổ chạy thử (1280×800, 100 chiến dịch mẫu): từ Tất cả chiến dịch quay lại đủ 100 dòng, dòng đang xem hiện trọn; từ bộ lọc TK zalo 999 quay lại đúng bộ lọc đó.

### Sửa các chỗ cắt chữ / tràn còn lại (16/12/2026, anh: "gặp thêm lỗi thì cập nhật xử lý, sau đó kiểm thử")

Đo lại trong cửa sổ chạy thử (1280×800, khung tài khoản và khung bên phải cùng mở, 100 chiến dịch mẫu), rồi sửa:

| Chỗ | Trước | Sửa |
|---|---|---|
| Dải trạng thái | Thiếu chỗ thì mục cuối bị cắt ("Ho…"), thanh cuộn ẩn, chuột thường không cuộn được | Thiếu chỗ thì có hai nút mũi tên (giữ chỗ cố định, nút ở đầu / cuối thì mờ), vệt mờ ở phía còn mục, con lăn dọc cuộn ngang, bấm mục khuất một phần thì cuộn cho hiện trọn |
| Ghi chú lỗi trên dòng (vd FB02) | Cắt ở hai dòng mà chữ rê chuột chỉ có "Đã bị dừng, xem lý do" khi ghi chú hiện đúng nguyên văn | Chữ rê chuột luôn có trọn ghi chú, kèm dòng tóm tắt hôm nay |
| Bấm đúp thẻ tài khoản | Bôi đen chữ của thẻ | Không bôi đen (chỉ ở khung tài khoản giao diện mới) |
| Thông tin tài khoản của tài khoản khác | Đầu khung và bên trong cùng ghi "Thông tin tài khoản" + tên | Bên trong chỉ còn nút làm mới |
| Kết quả chạy rộng hơn khung | Cuộn ngang kéo cả thanh lọc và dòng chuyển trang đi | Chỉ bảng cuộn, thanh lọc và dòng chuyển trang đứng yên |
| Ô tìm ở khung mở rộng | 170px, cắt chữ gợi ý (cần 225px) | Ít nhất 270px, giãn tới 460px |
| Tạo nhanh buổi tối | Giờ dừng bật sẵn (theo loại) mà đã qua giờ bắt đầu: "Chạy chiến dịch" bị chặn với câu "Các chỗ này nằm ở form đầy đủ", trong khi ô giờ dừng nằm ngay trên Tạo nhanh | Tạo nhanh tự báo ở mục Lịch chạy: "giờ dừng mỗi ngày (X) phải sau giờ bắt đầu (Y). Đặt giờ dừng muộn hơn, bỏ tích … hoặc chọn 8:00 sáng mai." (câu mới cho khách, chờ anh duyệt) |

Cách tìm ra lỗi Tạo nhanh: bài `run-quick-create-smoke` hỏng sau 20:30 (giờ dừng mặc định), hỏng y hệt trên mã trước đợt sửa này. Bài kiểm nay đặt giờ dừng 00:00 để kiểm câu báo rồi bỏ giờ dừng, chạy được ở mọi giờ.

Kiểm:
- `run-pool-ui` thêm nhóm 3d (`ui.tabs.arrows`, `ui.tabs.reach`, `ui.note.title`, `ui.hscroll.bar`); hạt giống 150 / 151 / 153: 1075 / 1079 / 1077 phép kiểm, 0 lỗi. Bỏ từng bản sửa thì cả 4 loại báo lỗi.
- `run-new-layout-smoke` thêm hai ca: bấm đúp không bôi đen, không lặp tiêu đề; 15 nhóm đạt. Bỏ từng bản sửa thì hỏng đúng ca đó.
- `run-quick-create-smoke` thêm ca giờ dừng; 13 nhóm đạt. Bỏ bản sửa thì hỏng.
- `run-ui-speed-smoke`, `command-palette-smoke`, `row-view-smoke`, `short-reason-smoke`, `quick-paste-smoke`: đạt.
- Giao diện cũ: so với bản trước chạy cùng lúc, 0 dòng khác. Chạy hai bản ở hai thời điểm khác nhau thì lệch 36 dòng chỉ vì giờ (sau 21:00 giờ hẹn kèm ngày mai).
- Bấm thử trong cửa sổ chạy thử: cả 7 chỗ trên chạy đúng.

### Gộp `dev_3` vào nhánh (17/12/2026)

`dev_3` có 20 commit mới (16/12, tới `2478a7914`): phát hành 12.2.0, chiến dịch TikTok - Gửi tin nhắn đến tài khoản (V800, V803), chuyển máy chủ sang Việt Nam (V801–V802), hộp thư Page dùng mã cuộc trò chuyện do tài khoản khác trên máy quét. 10 tệp hai bên cùng sửa, 2 tệp xung đột:

- `src/main/index.ts`: hai dòng import cạnh nhau, giữ cả hai.
- `CampaignFormModal.tsx`: `dev_3` thêm 4 luật TikTok - Nhắn tin vào chỗ kiểm cũ khi bấm Lưu; nhánh đã dời chỗ kiểm đó vào `scanFormIssues`. Chuyển sang: quá 9 ảnh thành `check('content', …)` chặn lưu; tin quá dài hỏi một lần đặt cạnh câu hỏi TikTok comment; danh sách người nhận lúc lưu ở `detailRowsForSave`; câu khi chưa có người nhận ở `check('details', …)`. Soát từng dòng `dev_3` thêm: không sót.
- `scripts/tiktok-message/form-ui-smoke.tsx` (bài của `dev_3`): chờ hộp báo lỗi, thêm `mirrorFormIssuesAsAlerts` để đọc thanh "Còn N chỗ cần sửa".

Kiểm trên nhánh đã gộp: typecheck, dựng app đạt; TikTok - Nhắn tin form 14 ca, bộ chạy 123 ca, khối trang đạt; chuyển máy chủ 20 nhóm + 2 kịch bản Electron; hộp thư Page 16 nhóm; bài kiểm backend của nhánh (gom tiến trình, danh sách lần trước, cổng cập nhật); 7 bài giao diện của nhánh; `run-pool-ui` hạt giống 150 / 151 / 153: 0 lỗi. Chưa thử chung trên app thật: bảng nhắc cập nhật lúc mở app và thông báo chuyển máy chủ có thể cùng hiện.

### Kiểm thử lại trên giao diện sau khi gộp (17/12/2026)

Theo yêu cầu "kiểm thử trực tiếp trên giao diện, mở app với code mới": mở app thật (bản dựng từ nhánh đã gộp) và cửa sổ chạy thử (data giả, thêm 5 chiến dịch TikTok - Gửi tin nhắn), bấm thử từng bước luồng tạo chiến dịch TikTok - Gửi tin nhắn.

- Lỗi 15 (có từ đợt 4, không do gộp): form đầy đủ bấm Lưu khi thiếu cả tên lẫn tài khoản thì câu "Chọn ít nhất một tài khoản…" cũng có nút "Đặt tên giúp". Nguyên nhân: một lần kiểm (`check('general', …)`) gộp ba câu, nút sửa truyền vào gắn cho mọi câu của lần kiểm. Sửa: tách ba câu thành ba lần kiểm, nút chỉ đi với câu thiếu tên.
- `run-pool-ui.cjs` thêm bước mở form đầy đủ, chọn TikTok - Gửi tin nhắn, lưu khi trống: phải có đủ 4 câu báo của loại này và "Đặt tên giúp" chỉ ở câu thiếu tên (code cũ hỏng đúng bước này). Data xuất trước 16/12 chưa có loại này thì bộ kiểm tự thêm.
- Máy chủ giả của cửa sổ thử (`pool-handlers.ts`) trả "đã lưu 0 dòng" cho lệnh lưu data nên lưu chiến dịch luôn báo "Không lưu đủ data": nay trả đúng số dòng. Sau đó luồng chạy trọn: 4 câu báo, "Đặt tên giúp", chọn tài khoản, dán 4 dòng (1 link sai, 1 link trùng) ra 2 người nhận, hỏi "Tin nhắn quá dài" (1.439 / 1.000 ký tự), "Vẫn lưu" lưu xong, ô "Không nhắn lại người đã nhắn" bật sẵn.
- Kiểm lại: typecheck; form TikTok - Nhắn tin 14 ca; 3 bài giao diện của nhánh; `run-pool-ui` data gốc hạt giống 150 / 151 / 153 và data có TikTok 150 / 151 / 153: 0 lỗi.
