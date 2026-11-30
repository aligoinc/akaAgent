# V687: không tải được tệp của chiến dịch thì thử lại thay vì dừng ngay (30/11/2026)

Trạng thái: **đã apply akachat 10:08:17 VN 30/11/2026** theo yêu cầu ("Apply ngay"; sổ `20261130030815`, md5 sổ = file `bb55679a…`, không apply lại; [biên nhận](../migrations/snapshots/engine-media-network-v687/apply-receipt.json)). Code ở nhánh `claude/media-network-retry`, đã merge `dev_3` qua [#849](https://github.com/aligoinc/akaAgent/pull/849) ngày 30/11 theo yêu cầu ("Mở PR và merge"). Anh chọn "Làm bản sửa" ngày 30/11/2026 và chốt cùng ngày: còn thử lại thì báo lỗi mạng, thử mãi không được phải dừng chiến dịch thì mới báo lỗi ảnh (lỗi mạng thì phải tự thử lại được, đã dừng nghĩa là thử lại cũng không được nữa).

## Vì sao

Nơi chạy (Desktop, App Server, Fly) không tải được tệp của chiến dịch từ kho lưu trữ thì luôn gửi mã `err_media_file_missing` (CFG01). Chính sách CFG01 tạm dừng chiến dịch ngay, kể cả khi chỉ đứt mạng một nhịp.

- 28/11 09:50–09:51 VN: VPS lỗi tải tệp một phút, 5 chiến dịch Zalo Server của 4 tổ chức dừng, 48 giờ sau vẫn dừng.
- Tổ chức 2172 (nhân viên 2398, một máy Windows): 42 chiến dịch dừng kiểu này từ 23/11.

## Đổi gì

| Tình huống (chưa gửi gì) | Trước | V687 |
|---|---|---|
| Không nối được (`fetch failed`), quá 60 giây, đang tải thì đứt (`terminated`), kho trả 408 / 425 / 429 / 5xx | CFG01, dừng ngay | thử lại, mã nội bộ `err_engine_media_unreachable` |
| HTTP 400 / 401 / 403 / 404 / 410, tệp mất trên máy (CFG20), không có nguồn, quá số tệp, ảnh hỏng, hết chỗ đĩa | dừng ngay | giữ nguyên |
| Đang gửi / đã gửi | | giữ nguyên |

`err_engine_media_unreachable` chép nguyên câu, mã công khai và chính sách của NET01 (V500 / V659): data về hàng đợi, khoá thao tác của tài khoản 5 phút rồi chạy tiếp, không tính lượt, 4 lần liền mới tạm dừng. Mã riêng để câu dừng biết là do tệp.

Mã mới vào `knownCodes` của `engine.error_watch` (NET01 và CFG01 đã ở đó từ 29/11), không thì bộ kiểm lỗi Facebook coi là mã chưa có kết luận và mở ca.

Câu khách thấy, đều là câu đã duyệt:

- Còn thử lại: `⚠️ Nhắn tin người lạ "09…": Kết nối mạng bị gián đoạn, tạm ngưng tài khoản tới 09:48 30/11 (NET01)`, ghi chú chờ `⏳ Kết nối mạng bị gián đoạn, chạy tiếp lúc 09:48 30/11 (NET01)`.
- Phải dừng: `Dừng sau 4 data lỗi/thất bại liên tiếp (ngưỡng 4): Không tải được ảnh, video hoặc tệp của chiến dịch (CFG01). Mở chiến dịch, chọn lại ảnh, video hoặc tệp rồi bấm Tiếp tục chiến dịch.`
- Lần thứ 4: tiến trình in dòng NET01 của data đó rồi ngay sau là câu dừng ở trên; ghi chú của data giữ câu NET01.

Thay thân `aka_agent_engine_classify_signal` và chỗ dựng câu dừng trong `aka_agent_engine_report_v1`. Nơi chạy luôn gửi kèm mã nên luật trong `auto_outcome_signal_rules` không đổi được. Có hiệu lực ngay với mọi bản app chạy engine v2, không cần build Desktop / App Server hay deploy Fly. Bộ chạy cũ không đổi.

## Có phân biệt được tệp hỏng với mạng tạm thời không

Phân biệt theo việc kho có trả lời hay không. Không phân biệt được ở `fetch failed` (nơi chạy không gửi kèm lý do sâu hơn, nên mất tên miền và đứt mạng trông giống nhau) và quá 60 giây (mạng chậm hoặc tệp nặng).

Kiểm 30/11/2026 (chỉ đọc + HEAD từng tệp), 82 chiến dịch Desktop / VPS không tải được tệp từ kho trong 30 ngày: cả 82 đã từng gửi thành công (80 gửi được trước khi lỗi); cả 564 tệp của chúng nằm ở kho của mình và đều còn (HTTP 200), tệp lớn nhất 16,9 MB.

## Giới hạn

- Khoá 5 phút theo tài khoản như NET01, nên chiến dịch khác của tài khoản đó cũng chờ 5 phút.
- Câu dừng theo lỗi cuối cùng: ba lần tải tệp hỏng rồi lần thứ tư mất mạng tới Zalo thì câu dừng là NET01.
- Nhắn theo SĐT: mỗi lần chạy lại tra SĐT của người đó thêm một lần (tệp được tải sau bước tìm SĐT).
- Chiến dịch đã dừng trước khi apply không tự chạy lại.
- Bấm Tiếp tục mà tệp vẫn không tải được thì dừng lại ngay ở lần hỏng kế tiếp (chuỗi lỗi chỉ về 0 khi gửi được, như mọi mã có ngưỡng).
- Gốc còn ở app: mỗi data tải lại cùng tệp một lần, một lần `fetch` duy nhất, hạn 60 giây, không thử lại trong lượt. Muốn giảm hẳn số lần hỏng phải sửa app (build Desktop / App Server, deploy Fly); V687 chỉ đổi cách xử lý sau khi đã hỏng.

## Kiểm

- `CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/engine-v2-media-network-v687-smoke.cjs` (19 nhóm: bản sao danh mục production, câu lỗi thật của code tải tệp, lõi + RPC engine thật, gửi dạng chia sẻ, bấm Tiếp tục, hai chiến dịch một tài khoản).
- Phát lại thật (chỉ đọc): `node scripts/engine-v2-media-network-v687-replay.cjs <catalog> <signals…>`, số liệu 7 ngày và 30 ngày tới 30/11: 0 thay đổi ngoài dự kiến (161 / 303.176 lượt và 222 / 530 lượt đổi, đều từ CFG01 ở pha chưa gửi).
- Bộ lập lịch Facebook Desktop thật, tải ảnh hỏng thật 4 lần rồi kho sống lại: `FB_DESKTOP_ONLY=V687 CHAT_REPO=… LC_ALL=C node scripts/engine-v2-facebook/desktop-fb-smoke.cjs`; cả bài 83/83.
- Bộ kịch bản sự cố với lỗi tải tệp tiêm vào (`SCENARIO_V687=1 SCENARIO_MEDIA_FAIL=0.25`, kèm các biến dựng DB như production): 6 lượt chạy, 8.410 lượt data, không vi phạm mới (hạt giống 12 có I11b đã biết, chạy không có V687 cũng ra); `SCENARIO_MEDIA_FAIL=0` ra cùng số lượt và số lần gửi như không có V687.

### Đối chiếu 222 lượt hỏng thật trong 30 ngày tới 30/11/2026 (89 chiến dịch, 23 nhân viên; chỉ đọc)

- Trước V687 mỗi lượt là một lần dừng; 30/11 còn 41 chiến dịch nằm dừng với câu này.
- Theo chuỗi lỗi thật, V687 chỉ dừng ở 8 lượt (chuỗi từ 4 lần hỏng liền), cả 8 ở tổ chức 1221 (một máy, tải ảnh quá 60 giây, ảnh khác nhau mỗi lần). Chuỗi này đo trên giờ khách tự bấm Tiếp tục, không phải nhịp 5 phút.
- 0 lượt có chuỗi từ 3 lỗi trở lên do nguyên nhân khác đứng trước, nên câu dừng không bị gán nhầm cho ảnh.
- Tổ chức 2172: 88/91 lượt có tài khoản khác cùng máy gửi được ảnh trong vòng 1 phút sau đó (cả máy hỏng 90 / 7.094 lần tải). Tổ chức 1221: hỏng 103 / 2.734, riêng 25/11 25 / 149. Mẫu số chỉ đếm các khung giờ quanh lượt hỏng (60 phút trước tới 40 phút sau), không phải cả 30 ngày.

## Apply / gỡ

`migrations/migration_v687_engine_media_network.sql` (sinh bằng `node scripts/build-v687-sql.cjs`). Thay thân hàm nên PostgREST nạp lại schema: apply ngoài giờ cao điểm. Gỡ: `migrations/rollback_v687_engine_media_network.sql`.
