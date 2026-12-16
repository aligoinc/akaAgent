# 07. Ô dán: tên bắt đầu bằng số đi sát SĐT

Phát hiện: `fuzz-pure.cjs` hạt giống 13, 14, 15 trên mẫu tên + SĐT thật mới (vòng 5). 14 dòng hỏng / ~15 nghìn dòng dán.

Ví dụ (SĐT thay giả):
- "1. 0850 001 007 1/1/2024 Vw Anh Phương" → mất SĐT (mong: 0850001007, tên "1/1/2024 Vw Anh Phương").
- "0084930001013 / 0340.001.001 29/05 Anh Quang Lợi" → mất SĐT thứ hai, tên "05 Anh Quang Lợi".
- "(0919) 677 768 / 84970001016 1322" → tên rỗng (mong "1322").
- "21 - 1/1/2024 Vw …", "7. 18/07/2024 …", "30 - 1322 (+84) …" → tên còn số thứ tự.
- "8) 17/06/2026 …" → tên "8 17/06/2026 …".

Nguyên nhân:
- Cụm SĐT (`PHONE_RUN`) dừng ở "/" nên "1" của "1/1/2024" dính vào cụm; `splitValidPhones` đòi phủ hết cụm tới cuối, không phủ được thì rơi về cách tách cũ.
- `NAME_NUMBERING` đòi ký tự ngay sau số thứ tự không phải chữ số.

Sửa (`src/shared/quickPaste.ts`):
- `splitValidPhones` trả thêm `keepTo`: mẩu số thừa ở cuối cụm (≤ 6 chữ số, không có "+", cách SĐT bằng khoảng trắng) ở lại làm tên. Chọn cách chia: nhiều SĐT nhất → nhiều số viết kiểu 0… / 84… nhất → ít chữ số thừa nhất → mẩu đầu ngắn nhất.
- `NAME_NUMBERING`: `N)` / `(N)` luôn bỏ; `N.` / `N:` bỏ khi sau là chữ, hoặc có khoảng trắng rồi tới số; `N -` bỏ khi sau gạch có khoảng trắng; phía sau phải còn chữ.

Giữ nguyên: số trần đầu dòng không có dấu trước SĐT vẫn là số thứ tự ("12 0909123456" → tên rỗng); mọi ca ở mục 1–7 của `quick-paste-smoke.cjs`; nhánh email / UID.

Chờ anh quyết: số trần đầu dòng khi dòng không còn chữ nào khác ("1322 (0370 001 002)") là tên hay số thứ tự.

Giới hạn: "0909 123 456 7" ra SĐT 0909123456, tên "7"; "100. 1322 0909123456" (mẩu đầu 7 chữ số) vẫn rơi về cách cũ; "18.07.2024 Lan" đứng ngay sau SĐT (8 chữ số dính cụm) vẫn rơi về cách cũ.
