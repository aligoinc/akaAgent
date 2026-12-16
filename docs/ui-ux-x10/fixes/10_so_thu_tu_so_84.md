# 10. Ô dán: số thứ tự đầu dòng bị lấy làm tên khi SĐT viết kiểu +84

**Phát hiện:** vòng 13, phần lõi hạt giống 49 trên mẫu data 3: 2 dòng "1322 (+84 900 001 008)" ra tên "1322", trong khi "1322 (0370 001 002)" ra tên rỗng.
Thử thêm: "12. (+84 900 001 008)" ra tên "12" (số thứ tự có dấu chấm cũng bị lấy làm tên).

**Mong đợi:** cùng một dòng thì cách viết số (0909…, +84…) không đổi tên đọc được. Số trần / số có dấu chấm đứng trước SĐT ở đầu dòng là số thứ tự (luật đang có, câu "tên hay số thứ tự" vẫn chờ anh chốt; bản sửa này chỉ làm hai cách viết số cho cùng kết quả).

**Nguyên nhân:** mẫu nhận cụm số (`PHONE_RUN`) không cho dấu "+" nằm giữa cụm, nên "1322 (+84 …)" thành hai cụm "1322" và "(+84 …)". Luật số thứ tự chỉ xét phần số nằm cùng cụm với SĐT, cụm SĐT lại không đứng đầu dòng.

**Sửa (`src/shared/quickPaste.ts`):** cụm SĐT đầu tiên mà phần đứng trước nó trên dòng chỉ là một số thứ tự (`LINE_NUMBER`: "12", "12.", "(12)", "12 -", cho phép ngoặc mở thừa ở cuối) thì bỏ phần đó như ca "1322 0909…".
- Không nhận "1322:" ("tên: SĐT", tên là "1322", như bài kiểm có sẵn).
- Không áp khi dòng đã bỏ cột số thứ tự tách bằng tab ("8⇥1322⇥0944…": "1322" là cột tên). Ca này tìm ra khi chạy lại các hạt giống cũ (22, 26 trên mẫu 3).

**Giữ nguyên:** "Phòng 302 (+84 …)" → "Phòng 302"; "12 Lan (+84 …)" → "12 Lan"; "1322 - +84 …" → "1322" (như "1322 - 0909…").

**Bộ kiểm:** `scripts/ui-speed-fe/quick-paste-smoke.cjs` thêm 10 ca (bản cũ hỏng 3).
