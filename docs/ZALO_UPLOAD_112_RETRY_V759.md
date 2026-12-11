# V759: Zalo trả 112 lúc tải ảnh / video / tệp lên thì thử lại như lỗi mạng

Trạng thái (11/12/2026): code trên nhánh `claude/zalo-upload-112`, **chưa apply production**. Chỉ đổi DB, không cần build Desktop / App Server hay deploy Fly.
Thay thân hai hàm nên PostgREST nạp lại schema: apply ngoài giờ làm việc.

## Sự cố

11/12/2026 16:03–16:17 VN Zalo trả mã 112 "Lỗi không xác định" cho bước **tải tệp lên** (`uploadAttachment` của zca-js) ở mọi tài khoản và mọi nơi
chạy (VPS, Fly, Desktop): 1.023 lượt / 331 tài khoản / 168 tổ chức. Số đo hàng rào media của từng lượt ghi `zaloRequestStarted: false` (chưa có yêu cầu
gửi tin nào), tức người nhận chưa nhận gì. Luật V509 / V725 xếp 112 khi nhắn tin cá nhân là "Nội dung quá dài": data đóng "thất bại", không gửi lại,
4 data liền thì tạm dừng chiến dịch. Kết quả: 135 chiến dịch / 85 tổ chức dừng với câu "Rút ngắn nội dung tin nhắn…", ~1.000 người nhận bị đóng.
124 / 135 chiến dịch đã gửi được 7.304 tin cùng nội dung trong ngày trước 16:03. 09/12 có hai đợt nhỏ (153 lượt). Từ khi có số đo (09/12) chưa lần
nào 112 xảy ra sau khi đã có yêu cầu gửi tin.

Anh chốt 11/12/2026: không đưa lại data / chiến dịch của sự cố; sửa cách báo và cách xử lý.

## Đổi gì

| | Trước | Sau V759 |
|---|---|---|
| Mã | Z112 "Nội dung quá dài" (người lạ / bạn bè), Z112 nhóm | mã nội bộ mới `err_engine_zalo_upload_rejected`, vẫn hiện Z112 |
| Data | đóng "thất bại", không gửi lại | về hàng đợi, không tính lượt |
| Tài khoản | không khoá | tạm ngưng mọi thao tác Zalo 5 phút (như NET01) |
| Chiến dịch | 4 data liền thì dừng | 4 lần liền thì dừng (như NET01) |
| Câu từng lần | "Zalo báo lỗi không xác định, chưa rõ nguyên nhân (Z112)" | "Zalo báo lỗi khi tải ảnh, video hoặc tệp lên; thử lại lúc 17:02 11/12 (Z112)" |
| Ghi chú chờ | | "⏳ Zalo báo lỗi khi tải ảnh, video hoặc tệp lên, chạy tiếp lúc … (Z112)" |
| Câu dừng | "… Nội dung quá dài (Z112). Rút ngắn nội dung tin nhắn…" | "Dừng sau 4 data lỗi/thất bại liên tiếp (ngưỡng 4): Zalo báo lỗi khi tải ảnh, video hoặc tệp lên (Z112). Bấm Tiếp tục chiến dịch để chạy lại." |

Câu và cách xử lý anh chốt qua hộp chọn 11/12/2026.

Nhận ra trong `aka_agent_engine_classify_signal` (nhánh mới trước bước xét mã gửi kèm): tín hiệu `zalo_code` 112, thao tác nhắn người lạ / bạn bè /
nhóm, `signal.media.zaloRequestStarted = false`, `signal.media.uploads` ≥ 1, không phải lượt chữ đã tới trước (`sequence = content_then_media`, giao
một phần). Chính sách chép từ các dòng NET01 của Zalo, chỉ thay câu. `aka_agent_engine_report_v1`: câu dừng của mã mới dùng chung nhánh Z112 của V727.

### Bản app không gửi số đo (phần bổ sung, anh chốt "Bổ sung" 11/12/2026)

Zalo trình duyệt (gửi không qua hàng rào) và Desktop dưới 11.4 không gửi số đo, nên lượt của chúng không biết 112 ở bước tải lên hay ở bước gửi.
Phần bổ sung chỉ áp cho lượt **không có số đo**; có số đo thì quyết định như trên (`zaloRequestStarted` false = lỗi tải lên, true = như cũ).

`aka_agent_engine_report_v1` đổi `err_engine_zalo_112_message_too_long` (người lạ / bạn bè; nhóm có mã riêng, không đổi) sang mã mới khi:
tín hiệu `zalo_code` 112, `signal.media.zaloRequestStarted` không có, không giao một phần (`evidence.partialDelivery`), và hàm mới
`private.aka_agent_engine_zalo_short_text_media(content, extra_settings, images, có bản ghi media)` trả đúng: chiến dịch có tệp, không bật AI viết lại
mỗi lượt, mẫu chữ dài nhất không quá 1.500 ký tự. Zalo nhận khoảng 2.100 ký tự khi chữ làm chú thích ảnh và dài hơn khi gửi chữ riêng (đo 12/11/2026), nên 112
với chữ ngắn không phải do nội dung quá dài. Mẫu tách như `splitContentVariants` của lõi (dấu `|` ngoài mọi cặp ngoặc, ký tự sau `\` giữ nguyên, ngoặc không đóng
thì phần sau không tách), nội dung định dạng bỏ thẻ HTML trước khi đo, nội dung nâng cao mỗi mục là một mẫu, emoji tính 2 như độ dài chuỗi của lõi.
Kết quả ghi `matchedBy = v759_short_text`. Hàm đo không vai trò nào gọi được (report_v1 chạy SECURITY DEFINER).

Đo trên dữ liệu thật (chỉ đọc): hàm đo khớp cách lõi tách mẫu ở 486 / 486 chiến dịch bị 112 trong 21 ngày; 228 lượt 112 không có số đo trong 21 ngày
(hầu hết trong các đợt 04/12 14h và 11/12 16h) thì 213 lượt đổi sang mã mới, 11 lượt giao một phần và 4 lượt có mẫu chữ trên 1.500 ký tự giữ như cũ.
21 ngày không có lượt 112 nào khi gửi chữ không kèm tệp.

Không đổi:
- 112 sau khi đã có yêu cầu gửi (chữ dài, nhóm từ chối chữ sau khi tệp đã vào): giữ V509 / V725 / V471.
- 114 ở bước tải lên: lỗi của tệp hoặc người nhận ("Tham số không hợp lệ"; chiến dịch 69828 ảnh lưu từ Zalo không đuôi, 39391 lỗi với mọi người
  nhận cả lúc kết bạn), thử lại không chữa được.
- Bản app không gửi số đo mà chữ dài hơn 1.500 ký tự, bật AI viết lại, hoặc ảnh đã tới mà chữ bị 112 (giao một phần): giữ "Nội dung quá dài".
- Bộ chạy cũ (tổ chức chưa bật engine v2).

## Kiểm

- `node scripts/build-v759-sql.cjs` sinh migration + bản gỡ (md5 thân phân loại `e9942d85…` → `4af5d0ff…`, report_v1 `79de5ad3…` → `cc8ec6fc…`).
- `CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/campaign-outcome-engine-v759-smoke.cjs` (9 nhóm): bản sao danh mục production 11/12
  (`scripts/fixtures/engine-v2-facebook/engine-catalog-20261211.json`, hoặc `V759_CATALOG=<tệp>` đọc mới bằng
  `scripts/engine-v2-facebook/export-engine-catalog.cjs`) chạy nguyên migration / bản gỡ (kèm 17 mẫu hàm đo, quyền gọi của hàm); lõi engine thật +
  cổng Zalo giả dựng lại ca 11/12 trước / sau / sau khi gỡ, kèm lượt không có số đo (chữ ngắn, chữ dài, AI viết lại, giao một phần).
- Bộ kịch bản sự cố: `SCENARIO_V687=1 SCENARIO_V698=1 SCENARIO_V732=1 SCENARIO_V759=1 SCENARIO_UPLOAD_112=0.05 node scripts/engine-v2-scenarios/run.cjs
  --rounds 4 --targets 30 --chaos 3 --inject 0.01 --dbchaos 0.01` (11/12, có phần bổ sung: 822 lượt, 4.041 lần gửi, 0 vi phạm mới).

## Apply / gỡ

Apply `migrations/migration_v759_zalo_upload_112_retry.sql` ngoài giờ làm việc (kiểm sổ, md5 + quyền của hai hàm, chính sách NET01 trước khi chạy;
phân loại mẫu, chính sách mới = NET01, mọi chính sách / lint khác giữ nguyên sau khi chạy). Gỡ: `migrations/rollback_v759_zalo_upload_112_retry.sql`.
