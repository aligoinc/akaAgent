# V764: Zalo từ chối lời mời kết bạn (311) 4 data liền thì tạm dừng chiến dịch

12/12/2026. Chỉ engine v2 (Desktop, App Server, Fly đọc chính sách từ DB), không cần build app hay deploy. **Đã apply akachat 10:10:16 VN 12/12/2026** (sổ
`20261212031015`, md5 sổ = tệp `d007f845…`, không apply lại; [biên nhận](../migrations/snapshots/zalo-friend-311-pause-v764/apply-receipt.json)); đã merge `dev_3` qua [#983](https://github.com/aligoinc/akaAgent/pull/983). Lúc giao
việc là V763, đổi số vì sổ production đã có `migration_v763_app_access_first_agent_package`.

## Vì sao

Zalo chỉ trả mã 311 "Yêu cầu kết bạn không thành công", không nói lý do (giống hệt ở 6.949 lượt 27/11 → 12/12 và nhật ký cũ từ 01/08; zca-js không
ghi chú mã này). Đo trên các chiến dịch kết bạn đã chạy thì Zalo lọc theo chữ trong ô "Nội dung kết bạn":

| Nội dung có chữ | Chiến dịch | Bị từ chối hết | Gửi được |
|---|---|---|---|
| "chương trình" | 62 | 60 | 2 (5 lời mời) |
| "thông báo" | 22 | 22 | 0 |
| "tài khoản" | 5 | 5 | 0 |
| "chúc mừng" (một khách) | 3 | 3 | 0 |
| "khuyến mãi" / "quà tặng" (không có hai chữ đầu) | 16 | 0 | 16 (3.342 lời mời) |

Không phải do ngành vay (66 / 71 mẫu có chữ "vay" gửi được), có SĐT, gửi cùng một câu hay tài khoản mới. Danh sách chữ của Zalo không biết hết và có
thể đổi ("hồ sơ" bị từ chối tới cuối tháng 11, đầu tháng 12 có mẫu gửi được).

Tên người nhận chèn vào nội dung cũng bị lọc: 14 chiến dịch đang gửi tốt (86–623 lời mời) chỉ dính 311 lẻ, 13 cái vì người nhận tên "Tài khoản bị khóa"
hoặc "… May Mắn". Vì vậy không dừng ngay lần đầu.

V500 xếp 311 như lỗi của từng người nhận (không tính lượt, không cộng chuỗi), nên app gửi hỏng tới hết danh sách: 40 chiến dịch / 11 tổ chức, 6.769
lời mời hỏng sau lần thứ 4; 5.165 người không nhận được gì mà data vẫn đóng "hoàn thành" (tin nhắn hết lượt ngày + "tiếp tục khi chạm giới hạn").

## Thay đổi (anh chốt 12/12/2026)

| | Trước | Sau |
|---|---|---|
| 311 lẻ | Ghi thất bại, chạy tiếp | Như cũ, câu "Zalo từ chối nội dung lời mời kết bạn (Z311)" |
| 311 ở 4 data liền | Chạy tiếp tới hết danh sách | Tạm dừng: "Dừng sau 4 data lỗi/thất bại liên tiếp (ngưỡng 4): Zalo từ chối nội dung lời mời kết bạn (Z311). Hãy sửa ô "Nội dung kết bạn" rồi bấm Tiếp tục." |
| Tính lượt, gửi lại | Không tính lượt, data đóng | Giữ nguyên |

- `auto_outcome_policies` dòng 311 × `zalo_add_friend` (id 169): `target_streak_effect` `increment`, `streak_threshold` 4, `campaign_effect` `pause`,
  `log_template` câu mới. Data có tin nhắn gửi được mà lời mời hỏng vẫn cộng chuỗi.
- `auto_error` 311: `customer_title` / `customer_help` (bộ chạy cũ không đọc hai cột này, giữ câu và cách chạy cũ).
- `aka_agent_engine_report_v1` (md5 `6205677d…` → `b480c9e4…`): một nhánh câu dừng, xét cả mã làm đủ ngưỡng (`v_thr_source`) vì bước đổi tên / gắn tag
  của cùng data có thể cũng lỗi.
- Bấm Tiếp tục mà chưa sửa nội dung: thêm 1 data là dừng lại (bộ đếm chỉ về 0 khi có lần gửi được).
- Dừng cả chiến dịch nên tin nhắn cũng dừng tới khi khách sửa nội dung.

## Kiểm thử

- `CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/campaign-outcome-engine-v764-smoke.cjs` (11 nhóm; `V764_CATALOG=<tệp của export-engine-catalog.cjs>` để
  chạy trên danh mục đọc mới, đã đạt với danh mục production 12/12): nguyên tệp migration / bản gỡ, so mọi mã × thao tác × nơi chạy × pha, lint không
  thêm dòng; lõi engine thật: hỏng liên tục, lỗi lẻ vì tên người nhận, 3 lần liền rồi gửi được, Tiếp tục khi chưa sửa / đã sửa, người nhận chặn tin,
  chỉ kết bạn, tin nhắn hết lượt ngày, bước đổi tên cũng lỗi, gỡ.
- Bộ kịch bản: `SCENARIO_V581=1 SCENARIO_V687=1 SCENARIO_V698=1 SCENARIO_V759=1 SCENARIO_V764=1 SCENARIO_FRIEND_311=0.4 node scripts/engine-v2-scenarios/run.cjs
  --rounds 4 --targets 30 --chaos 3 --inject 0.01 --dbchaos 0.01` (seed 1, 2): 0 vi phạm mới; thêm bất biến I16 (không quá 4 lần 311 liền trong một lượt).
- Phát lại thứ tự kết quả thật 27/11 → 12/12 của 56 chiến dịch có 311 (đọc chỉ đọc) qua đúng hàm đã sửa trên DB thử: dừng 40 / 40 chiến dịch bị từ chối
  liên tục (38 cái ở lời mời hỏng thứ 4, 2 cái ở lời mời thứ 3 vì có thêm data lỗi khác cùng cộng chuỗi), tránh được 6.771 lời mời hỏng, không dừng cái nào trong 16
  chiến dịch chỉ dính lẻ.
- Cố tình làm hỏng bản sửa 9 kiểu (ngưỡng 3 / 5, không cộng chuỗi, không dừng, dừng ngay, tính lượt, câu thiếu bước tiếp…): bài kiểm bắt đủ 9.
- Nơi khác đọc câu: email / thông báo "lý do thất bại" và trang tra mã lỗi lấy `customer_title` nên tự hiện câu mới; Web đổi "data" thành "người nhận" trong
  ghi chú dừng như mọi câu cùng loại. Bước so chính sách của migration mất ~1,8 giây mỗi lượt trên production.

## Đã đưa lên

Apply giữa giờ làm việc theo yêu cầu ("apply luôn đi"): PostgREST nạp lại schema 10,3 giây, 606 request quá 1 giây, 3 lần ghi kết quả hết hạn, 0 lỗi 503. Hai
chiến dịch thật đầu tiên dừng đúng ở lần từ chối thứ 4 lúc 10:13 VN. Gỡ: `migrations/rollback_v764_zalo_friend_request_rejected_pause.sql` (cũng thay hàm nên
chạy ngoài giờ làm việc). Không sửa tệp migration nữa; đổi tiếp `aka_agent_engine_report_v1` thì dựng từ thân md5 `b480c9e4…`.

## V766: thêm các chữ nên bỏ vào câu dừng

Sau V764, tổ chức 2589 đọc câu dừng rồi tự sửa nội dung 3 lần trong 10 phút nhưng bỏ nhầm chữ, lời mời vẫn bị từ chối. Anh duyệt nguyên câu mới
(12/12/2026): `… Hãy sửa ô "Nội dung kết bạn" (nên bỏ các chữ như "chương trình", "thông báo", "tài khoản", "chúc mừng") rồi bấm Tiếp tục.`

[V766](../migrations/migration_v766_zalo_friend_request_word_hint.sql) chỉ đổi `auto_error.customer_help` của mã 311, không thay hàm. **Đã apply akachat 10:51:43
VN 12/12/2026** (sổ `20261212035143`, md5 sổ = tệp `ba272942…`, không apply lại; [biên nhận](../migrations/snapshots/zalo-friend-311-pause-v764/apply-receipt-v766.json)); ghi
chú đã lưu trước đó giữ câu cũ. Muốn gỡ V764 thì gỡ V766 trước. Kiểm cùng bài `campaign-outcome-engine-v764-smoke.cjs` (nay 13 nhóm).
