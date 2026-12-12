# V765: Zalo trả 114 "Tham số không hợp lệ" vì danh sách sai thì nói đúng nguyên nhân và dừng chiến dịch

12/12/2026. Chỉ engine v2 (Desktop, App Server, Fly đọc từ DB), không cần build app hay deploy. **Đã apply akachat 11:59:21 VN 12/12/2026** theo
yêu cầu ("apply luôn"; sổ `20261212045921`, md5 sổ = file `500647ac…`, không apply lại; PostgREST nạp lại schema 3,7 s, 0 lỗi 5xx do bản này;
[biên nhận](../migrations/snapshots/zalo-114-cause-v765/apply-receipt.json)). Merge `dev_3` qua [PR #992](https://github.com/aligoinc/akaAgent/pull/992) 12/12/2026 theo yêu cầu ("Làm đi").

## Vì sao

UID người và mã nhóm của Zalo đều riêng theo từng Zalo đăng nhập. Danh sách quét bằng Zalo này đem gửi bằng Zalo khác thì Zalo trả 114 cho mọi data.
V500 xếp 114 là lỗi của từng người nhận (không tính lượt, không cộng chuỗi), nên app chạy hết danh sách, đóng hết data, câu "Tham số không hợp lệ" không nói
gì. V581 / V698 đã tách các trường hợp nhắn người; nhắn nhóm và đổi Zalo đăng nhập thì chưa.

Mọi lượt Z114 lúc gửi 14/11 → 12/12 (đọc chỉ đọc production):

| Nguyên nhân | Lượt | Chiến dịch |
|---|---|---|
| Nhắn nhóm mà danh sách là người (mã nằm trong danh bạ của tổ chức) | 677 | 2 |
| Nhắn nhóm bằng danh sách nhóm của tài khoản khác | 27 | 1 |
| Nhắn người: danh sách quét lúc tài khoản đăng nhập Zalo khác | 385 | 3 |
| Người nhận là chính tài khoản đang gửi (lượt lẻ) | 42 | 41 |
| Còn lại: trước 20/11 (V581 đã xử lý từ đó: UID của tài khoản khác, SĐT ở cột UID) hoặc không rõ | 1.138 | 12 |

Cả 1.957 nhóm gửi được trong cùng thời gian đều có mã trong `zalo_groups` của chính tài khoản; 0 / 704 nhóm bị 114 có. Đường khách tạo ra: form Web cho
Sửa đổi loại chiến dịch / tài khoản mà giữ danh sách cũ, rồi nhân bản.

## Thay đổi (anh chốt 12/12/2026)

| Mã | Khi nào | Data | 4 data liền |
|---|---|---|---|
| DAT05 (mới) | Nhắn nhóm, mã là người | Đóng "thất bại" | Tạm dừng |
| DAT04 | Nhắn nhóm, mã nhóm của tài khoản khác cùng tổ chức | Giữ lại; đổi về đúng tài khoản thì tự về hàng đợi | Tạm dừng |
| DAT06 (mới) | Nhắn người, Zalo không trả hồ sơ, UID có trong danh bạ của chính tài khoản | Về hàng đợi | Tạm dừng |
| DAT03 | Nhắn người, UID là chính tài khoản gửi | Như Z114 | Không dừng |
| Z114 | Không rõ | Như trước | Không dừng |

Cả năm đều không tính lượt. Câu (anh duyệt nguyên văn 12/12):

- DAT05: "Đây là một người, không phải nhóm Zalo (DAT05)"; ghi chú dừng "Dừng sau 4 data lỗi/thất bại liên tiếp (ngưỡng 4): Danh sách của chiến dịch là người,
  không phải nhóm Zalo (DAT05). Hãy chọn lại danh sách nhóm rồi bấm Tiếp tục."
- DAT04 khi nhắn nhóm: câu đã duyệt, "Người nhận này" thành "Nhóm này".
- DAT06: "Danh sách này quét lúc tài khoản đăng nhập Zalo khác nên Zalo hiện tại không gửi được (DAT06)"; ghi chú dừng thêm "Hãy đăng nhập lại đúng Zalo đã quét danh
  sách, hoặc quét lại danh sách, rồi bấm Tiếp tục."

## Cách làm

- `private.aka_agent_engine_zalo_114_cause` (mới, không vai trò nào gọi được từ ngoài): chỉ tra SAU khi Zalo đã trả 114, không chặn trước khi gửi. Nhóm: có trong
  `zalo_groups` của Zalo đang đăng nhập → không rõ; của tài khoản khác cùng tổ chức → DAT04; có trong `zalo_users` của tổ chức → DAT05. Xét nhóm của mình trước vì
  `zalo_users` có lẫn vài mã nhóm. Người: UID của chính nick → DAT03; không có hồ sơ mà UID có trong danh bạ của nick → DAT06 (Zalo còn trả hồ sơ thì UID đúng; nhắn
  theo SĐT tra UID mới mỗi lượt nên không xét).
- `aka_agent_engine_report_v1` (md5 `f20f38a6…` của V762 → `e23b7abd…`): gọi hàm trên khi mã là Z114, tín hiệu `zalo_code` 114, không phải giao một phần;
  `matchedBy` = `v765_114_cause`; câu dừng của DAT05 / DAT06 ghép bước tiếp theo. Bản sau của hàm này dựng từ `scripts/build-v765-sql.cjs`.
- `private.aka_agent_uid_account_release` (trigger V679, md5 `688b6e2b…` → `13750562…`): đổi tài khoản của chiến dịch nhắn nhóm thì trả data DAT04 có mã trong
  `zalo_groups` của tài khoản mới. Không thêm nhắn nhóm vào `aka_agent_uid_guard_action` vì hàm đó quyết định cả việc chặn lúc lưu.
- Gửi dạng chia sẻ không cần sửa: cả lô hỏng thì dừng như hôm nay, lý do là câu mới.
- Bộ chạy cũ không thấy DAT05 / DAT06 (không có mã Zalo).

## Cần biết

- Khách đăng nhập nhầm Zalo rồi tự đăng nhập lại đúng thì nay phải bấm Tiếp tục (66342: 5 người hỏng trong 4 phút, trước đây chiến dịch tự chạy tiếp nhưng 5 người đó
  bị bỏ; nay dừng, cả 5 còn nguyên và nhận được tin sau khi Tiếp tục).
- Bấm Tiếp tục mà chưa sửa thì thêm 1 data là dừng lại.
- Chiều ngược lại (nhắn người bằng danh sách nhóm) mới thấy 3 data ở một chiến dịch, chưa làm.
- Chặn ngay lúc lưu cho "Nhắn tin vào nhóm" chưa làm (cần DB + API Web + Desktop).

## Kiểm thử

- `CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/campaign-outcome-engine-v765-smoke.cjs` (19 nhóm; `V765_CATALOG=<tệp của export-engine-catalog.cjs>` để chạy
  trên danh mục đọc mới, đã đạt với danh mục production 12/12): nguyên tệp migration / bản gỡ, so mọi mã × thao tác × nơi chạy × pha (chỉ DAT04 × nhắn nhóm đổi), lint
  không thêm dòng; lõi engine thật: ba ca thật trước / sau / sau khi gỡ, Tiếp tục khi chưa sửa / đã sửa, đổi về đúng tài khoản, đăng nhập lại đúng Zalo (không gửi trùng),
  danh sách lẫn, dưới 4 data, gửi cho chính mình, không rõ nguyên nhân, gửi dạng chia sẻ, giao một phần, bản app cũ.
- Cố tình làm hỏng bản sửa 13 kiểu (không xét nhóm của mình, bỏ qua hồ sơ, xét cả nhắn theo SĐT, không lọc tổ chức, ngưỡng 5, đóng data DAT06, không trả data khi đổi tài khoản, xét cả giao một
  phần, không chuẩn hoá UID, không xét cùng nick, câu dừng thiếu bước tiếp theo, bỏ UID của data, bỏ nick trên Fly): bài kiểm bắt đủ 13.
- Bộ kịch bản `SCENARIO_FACEBOOK_MIGRATIONS=1 SCENARIO_V581=1 SCENARIO_V687=1 SCENARIO_V698=1 SCENARIO_V759=1 SCENARIO_V764=1 SCENARIO_V762=1 SCENARIO_V765=1 node
  scripts/engine-v2-scenarios/run.cjs --rounds 4 --targets 30 --chaos 3 --inject 0.01 --dbchaos 0.01`: không có danh sách sai thì kết quả giống hệt lượt không có V765; thêm
  `SCENARIO_WRONG_LIST=0.25` (seed 1, 7): 0 vi phạm mới, có bất biến I18 (không quá 4 data sai liền trong một lượt).
- Phát lại 20.461 kết quả thật của 58 chiến dịch từng gặp 114 (đọc chỉ đọc, mã người nhận đã che) qua đúng hàm mới: 6 chiến dịch dừng, cả 6 sai danh sách thật; 677 / 27 / 385 /
  42 lượt đổi câu đúng như bảng trên; không dừng chiến dịch nào đang gửi được cho đúng danh sách.
- So ngẫu nhiên với mô hình viết độc lập: `PG_MODULE_DIR=<akaAgentChatApi> LC_ALL=C node scripts/zalo-uid-account-guard/fuzz-round.cjs --seed N --v698 --v765 --checks 2000`
  (hàm tra nguyên nhân + trả data khi đổi tài khoản; tài khoản cùng nick, mã trùng, UID dính khoảng trắng / đuôi `_0`): 40 vòng, hơn 180.000 phép kiểm, 0 lỗi.
- Kịch bản lỗi nặng hơn (`--chaos 5 --inject 0.03 --dbchaos 0.03`, 30–60% chiến dịch sai danh sách, kèm 311, 112 lúc tải tệp, chạy cùng lúc V670, V681, V761; seed 11–14):
  0 vi phạm mới. Facebook dùng chung `report_v1`: 10 nhóm ca đăng nhóm qua bộ lập lịch Desktop thật đạt. Bài kiểm V581 / V698 / V759 / V762 / V764 vẫn đạt.
- Tốc độ phép tra trên production (EXPLAIN chỉ đọc): tổ chức nhiều tài khoản nhất (255) ~10–25 ms, chỉ chạy khi Zalo trả 114.

Gỡ: `rollback_v769_zalo_upload_http_5xx_not_sent.sql` trước (V769 apply cùng ngày, dựng trên thân của V765), rồi
`migrations/rollback_v765_zalo_114_cause.sql` (trả hai thân hàm, bỏ hàm tra, bỏ chính sách, tắt hai mã).
