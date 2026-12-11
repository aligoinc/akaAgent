# V759: Zalo trả 112 lúc tải ảnh / video / tệp lên thì thử lại như lỗi mạng

Trạng thái (11/12/2026): code trên nhánh `claude/zalo-upload-112` (PR #978), **đã apply akachat 21:21:48 VN 11/12/2026** (sổ `20261211142148`, md5 sổ = file
`0319caaa…`, không apply lại; [biên nhận](../migrations/snapshots/zalo-upload-112-v759/apply-receipt.json)). Chỉ đổi DB, không cần build Desktop / App Server hay deploy Fly.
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

### Khi nào 112 không thể do chữ dài (anh chốt 11/12/2026: "Bổ sung", luật tin chỉ có chữ, giao một phần, "Áp luật chữ ngắn")

"Số đo" là bản ghi của app về lượt gửi tệp (đã tải tệp lên chưa, đã gửi yêu cầu gửi tin chưa, lỗi ở bước nào). Có số đo: Desktop từ 11.4, App Server
trên VPS, Fly. Không có số đo: Zalo trình duyệt (gửi không qua hàng rào), Desktop dưới 11.4, mọi tin chỉ có chữ. Thiếu số đo vẫn biết người nhận chưa
nhận gì (Zalo đã trả lỗi cho lệnh gửi; ảnh tới mà chữ lỗi hoặc ngược lại được ghi riêng là giao một phần), chỉ không biết nguyên nhân.

`aka_agent_engine_report_v1` đổi `err_engine_zalo_112_message_too_long` (người lạ / bạn bè; nhóm có mã riêng, không đổi) khi:
- **Giao một phần, chữ đã tới rồi tệp bị 112** (`evidence.partialStage = media_after_content`: nội dung định dạng kèm 1 tệp gửi chữ trước): chữ đi
  được nên không phải chữ dài → mã tải tệp. Người nhận không gửi lại (đã nhận chữ), cộng chuỗi, 4 lần liền mới dừng với câu dừng mới (trước đó V725
  dừng chiến dịch ngay từ lần đầu với "Nội dung quá dài"). Câu từng lần: "Người nhận đã nhận chữ nhưng chưa nhận được ảnh. Zalo báo lỗi khi tải
  ảnh, video hoặc tệp lên (Z112)", không có "thử lại lúc" vì người nhận này không được gửi lại.
- **Mọi trường hợp còn lại mà chữ ngắn** (không có số đo; đã gửi yêu cầu gửi tin rồi bị 112; tệp đã tới rồi chữ bị 112): hàm
  `private.aka_agent_engine_zalo_112_short_kind(content, extra_settings, images, có bản ghi media)` trả `media` / `text` khi không bật AI viết lại
  mỗi lượt và mẫu chữ dài nhất không quá 2.000 ký tự, NULL khi không. Mốc 2.000: đo 12/11/2026 chữ làm chú thích ảnh gửi được tới 2.157 ký tự, 112 do
  chữ dài ngắn nhất 2.341 ký tự, chữ gửi riêng 2.757 ký tự vẫn đi; hàm đo mẫu (biến như tên khách chưa điền) nên chừa khoảng cho phần điền thêm.
  Tra lại 11/12 (nhật ký lỗi Zalo của Desktop / VPS từ 06/2026): 17 chiến dịch bị 112 ngay data đầu có chữ 2.341 – 3.591 ký tự (một chiến dịch
  26.623), khách sửa ngắn lại là gửi được; chưa lần nào chữ dưới 2.341 ký tự bị chặn vì dài; vùng 2.300 – 2.900 lúc được lúc không. Anh chốt nâng
  mốc từ 1.500 lên 2.000 (11/12; còn chừa ~340 ký tự cho phần điền thêm): 74 chiến dịch nhắn người lạ / bạn bè đang dùng có mẫu dài nhất 1.501 –
  2.000 ký tự được xếp đúng lỗi tạm thời; 235 chiến dịch 2.001 – 2.340 ký tự và 222 chiến dịch AI viết lại vẫn như cũ.
  - Chưa có yêu cầu gửi tin nào và chắc chắn có tệp (`media`) → mã tải tệp.
  - Đã gửi yêu cầu gửi tin (`zaloRequestStarted = true`), chữ gửi trước tệp (`content_then_media`) mà chữ lỗi, tin chỉ có chữ, hoặc nội dung nâng
    cao có mục có tệp lẫn mục không (`text`) → mã thứ hai `err_engine_zalo_send_rejected` (Z112) "Zalo báo lỗi khi gửi tin", câu từng lần "Zalo báo
    lỗi khi gửi tin; thử lại lúc … (Z112)", câu dừng "… Zalo báo lỗi khi gửi tin (Z112). Bấm Tiếp tục chiến dịch để chạy lại.". Zalo đã trả lỗi
    nên người nhận chưa nhận gì ở lần gửi đó, gửi lại không trùng.
  - Tệp đã tới rồi chữ bị 112 (`partialStage = content_after_media`) → mã gửi tin, người nhận không gửi lại (đã nhận ảnh), cộng chuỗi, 4 lần liền mới
    dừng (trước đó V725 dừng ngay); câu "Người nhận đã nhận ảnh nhưng chưa nhận được chữ. Zalo báo lỗi khi gửi tin (Z112)".
  Hai mã cùng chính sách NET01 (người nhận về hàng đợi trừ khi giao một phần, tạm ngưng mọi thao tác Zalo của tài khoản 5 phút).

Mẫu tách như `splitContentVariants` của lõi (dấu `|` ngoài mọi cặp ngoặc, ký tự sau `\` giữ nguyên, ngoặc không đóng thì phần sau không tách), nội
dung định dạng bỏ thẻ HTML trước khi đo, nội dung nâng cao mỗi mục là một mẫu, emoji tính 2 như độ dài chuỗi của lõi. Kết quả ghi `matchedBy`
`v759_partial_media` / `v759_partial_text` / `v759_short_send` / `v759_short_text`. Hàm đo không vai trò nào gọi được (report_v1 chạy SECURITY DEFINER).

Đo trên dữ liệu thật (chỉ đọc, 21 ngày tới 11/12): hàm đo khớp cách lõi tách mẫu ở 486 / 486 chiến dịch bị 112. 1.273 lượt 112 khi nhắn người lạ /
bạn bè: 1.030 nhận ra bằng số đo, 26 giao một phần chữ đã tới rồi tệp lỗi (26 chiến dịch từng bị dừng ngay, 19 trong sự cố 11/12), 214 không có số
đo chữ ngắn; còn 3 lượt giữ "Nội dung quá dài" (bật AI viết lại). Không lượt nào là tin chỉ có chữ, đã gửi yêu cầu gửi
tin, hay tệp đã tới rồi chữ bị 112 (từ khi có số đo 09/12 chưa gặp): luật chữ ngắn cho các trường hợp này là để phòng khi Zalo lỗi đúng bước gửi tin.

Không đổi:
- Chữ dài hơn 2.000 ký tự hoặc bật AI viết lại (mọi trường hợp, kể cả giao một phần tệp đã tới rồi chữ lỗi): giữ "Nội dung quá dài" (V509 /
  V725 / V727).
- Nhắn nhóm ngoài trường hợp có số đo lúc tải tệp: giữ "Zalo từ chối gửi nội dung vào nhóm này" (V471).
- 114 ở bước tải lên: lỗi của tệp hoặc người nhận ("Tham số không hợp lệ"; chiến dịch 69828 ảnh lưu từ Zalo không đuôi, 39391 lỗi với mọi người
  nhận cả lúc kết bạn), thử lại không chữa được.
- Bộ chạy cũ (tổ chức chưa bật engine v2).

## Kiểm

- `node scripts/build-v759-sql.cjs` sinh migration + bản gỡ (md5 thân phân loại `e9942d85…` → `4af5d0ff…`, report_v1 `79de5ad3…` → `6205677d…`).
- `CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/campaign-outcome-engine-v759-smoke.cjs` (11 nhóm): bản sao danh mục production 11/12
  (`scripts/fixtures/engine-v2-facebook/engine-catalog-20261211.json`, hoặc `V759_CATALOG=<tệp>` đọc mới bằng
  `scripts/engine-v2-facebook/export-engine-catalog.cjs`) chạy nguyên migration / bản gỡ (kèm 21 mẫu hàm đo, quyền gọi của hàm); lõi engine thật +
  cổng Zalo giả dựng lại ca 11/12 trước / sau / sau khi gỡ, kèm lượt không có số đo (chữ ngắn, chữ dài, AI viết lại), tin chỉ có chữ (ngắn / dài),
  giao một phần (chữ đã tới rồi ảnh lỗi: trước V759 dừng ngay, sau V759 4 lần liền; ảnh đã tới rồi chữ ngắn lỗi: 4 lần liền, chữ dài: như cũ),
  đã gửi yêu cầu gửi tin (chữ ngắn / dài), chữ gửi trước ảnh mà chữ lỗi.
- Bộ kịch bản sự cố: `SCENARIO_V687=1 SCENARIO_V698=1 SCENARIO_V732=1 SCENARIO_V759=1 SCENARIO_UPLOAD_112=0.05 node scripts/engine-v2-scenarios/run.cjs
  --rounds 4 --targets 30 --chaos 3 --inject 0.01 --dbchaos 0.01` (11/12, bản cuối: 824 lượt, 4.053 lần gửi, 0 vi phạm mới).

## Apply / gỡ

Apply `migrations/migration_v759_zalo_upload_112_retry.sql` ngoài giờ làm việc (kiểm sổ, md5 + quyền của hai hàm, chính sách NET01 trước khi chạy;
phân loại mẫu, chính sách mới = NET01, mọi chính sách / lint khác giữ nguyên sau khi chạy). Gỡ: `migrations/rollback_v759_zalo_upload_112_retry.sql`.

Đã apply 21:21:48 VN 11/12/2026: chạy thử nguyên migration trong giao dịch tự huỷ lúc 21:20:58 (0 lỗi 5xx), rồi apply bằng
`scripts/make-migration-ledger-apply.cjs` + `supabase db query --linked`; sau apply hai hàm đúng md5 bản sinh, mã 222 / 223, 24 dòng chính sách,
lint không thêm dòng, PostgREST nạp lại schema 3,2 s, 0 lỗi 5xx / 503, engine vẫn báo kết quả (88 kết quả / 35 chiến dịch trong 33 giây đầu).

## Sửa ghi chú chiến dịch dừng oan (21:30 VN 11/12/2026)

Anh yêu cầu sửa ghi chú cho khách khỏi tưởng do nội dung, chiến dịch vẫn để tạm dừng. Đã đổi ghi chú của 89 chiến dịch đang tạm dừng (chỉ `note` +
`updated_at`, không đổi trạng thái, không đụng data): 75 chiến dịch dừng sau 4 lần liền ở sự cố 11/12 sang câu dừng V759 "Dừng sau 4 data lỗi/thất
bại liên tiếp (ngưỡng 4): Zalo báo lỗi khi tải ảnh, video hoặc tệp lên (Z112). Bấm Tiếp tục chiến dịch để chạy lại."; 14 chiến dịch bị dừng ngay sau
1 lần (9 giao một phần ở sự cố 11/12, 5 của đợt Zalo lỗi 04/12 14:24, chữ ngắn) sang "Zalo báo lỗi khi tải ảnh, video hoặc tệp lên (Z112). Bấm Tiếp
tục chiến dịch để chạy lại." Giữ nguyên 21901 / 38890 (chữ dài thật). Dòng lịch sử chạy và thông báo đã gửi lúc dừng vẫn giữ câu cũ. Biên nhận và
danh sách mã: `migrations/snapshots/zalo-upload-112-v759/note-fix-receipt.json`.

## Câu cho khách đổi ở V760 (21:42 VN 11/12/2026)

Anh thấy "Zalo báo lỗi khi …" không cho khách biết là lỗi gì, và lo trường hợp lỗi do chính tệp. Số đo 09–11/12: 383 chiến dịch bị
112 lúc tải tệp lên, 382 gửi được chính các tệp đó trước hoặc sau đợt lỗi; 112 lúc tải lên chỉ xảy ra theo đợt cùng lúc trên hàng trăm tài
khoản, còn lỗi do tệp thì Zalo trả 114 hoặc app báo CFG01 / CFG20. Anh chốt qua hộp chọn, [V760](../migrations/migration_v760_zalo_112_customer_text.sql)
(chỉ dữ liệu, đã apply 21:42:13 VN, sổ `20261211144213`):

- Tải tệp lên: "Zalo không nhận ảnh, video hoặc tệp, thường do lỗi tạm thời phía Zalo"; từng lần "…; thử lại lúc {until}"; dừng chiến dịch
  "… (Z112). Bấm Tiếp tục chiến dịch để chạy lại; nếu vẫn dừng vì lỗi này, thử thay ảnh, video hoặc tệp khác."
- Gửi tin: "Lỗi tạm thời phía Zalo khi gửi tin"; từng lần "…; thử lại lúc {until}"; dừng chiến dịch "… (Z112). Bấm Tiếp tục chiến dịch để chạy lại."

Ghi chú của 89 chiến dịch dừng oan đổi theo câu mới lúc 21:42:26 VN, vẫn tạm dừng. Các câu "Zalo báo lỗi khi …" ở trên là bản V759,
đã thay.
