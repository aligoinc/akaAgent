# 01. Ô dán danh sách mất tên / mất SĐT (vòng 1)

Phát hiện: `fuzz-pure.cjs` hạt giống 1–3, ~350 dòng lỗi mỗi kiểu (tổng ~4.000 / 6.000 dòng sinh có đáp án).
Ví dụ → mong đợi → thực tế:
- `Đỗ Đức Dũng - 0901⍽000⍽013` (dấu cách cứng) → tên "Đỗ Đức Dũng" → tên trống.
- `1) Kieu Lan 0901.000.012` → "Kieu Lan" → "1) Kieu Lan".
- `12. 0901 000 015 Chị Lan` → 0901000015 → 120901000015 (mất số).
- `Phòng 302 0901 000 016` → tên "Phòng 302", SĐT 0901000016 → SĐT sai.
- `Hạnh Mai (+84901000018)` → "Hạnh Mai" → "Hạnh Mai ( )".

Nguyên nhân: mẫu tìm SĐT chỉ nhận dấu cách ASCII, không phân biệt số thứ tự / số trong tên với đầu SĐT, `cleanName` chỉ cắt dấu ở hai đầu.
Cách sửa (chỉ nhánh SĐT của `splitQuickPasteLine`): chuẩn hoá chữ số toàn khổ, ký tự ẩn cạnh số, dấu cách Unicode; bỏ số thứ tự đầu dòng (tab hoặc `. ) : -`); tách cụm số thành các SĐT hợp lệ theo `normalizeImportPhone` (đã có), mẩu số đầu không thuộc SĐT trả về tên; dọn ngoặc rỗng / lẻ trong tên. Không hợp lệ thì đi đường cũ `splitPhoneRun` (số máy bàn vẫn bị báo sai như trước).
Giữ nguyên: nhánh email / uid, `parseQuickPaste`, dạng `found:false`, 6 dòng mẫu của `quick-paste-smoke.cjs`.
Ca mơ hồ (ghi trong code): `Nhà số 84 0909123456` → số thắng (84 là đầu +84); `1 Nguyễn A 0909…` giữ "1" trong tên (chỉ tab hoặc `. ) : -` mới là số thứ tự).
