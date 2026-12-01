# V698: ba chỗ engine Zalo xử lý sai nguyên nhân (01/12/2026)

Anh yêu cầu "Làm bản sửa" sau lần kiểm sức khoẻ sáng 01/12; hành vi và câu cho khách anh chọn từng mục qua hộp chọn.
Tình trạng: code đã merge 01/12 theo yêu cầu ("Mở PR và merge"): akaAgent `dev_3` qua [#867](https://github.com/aligoinc/akaAgent/pull/867), ChatApi `dev` qua [aligoinc/akaAgentChatApi#215](https://github.com/aligoinc/akaAgentChatApi/pull/215), WebApp `dev_1` qua [aligoinc/akaAgentWebApp#361](https://github.com/aligoinc/akaAgentWebApp/pull/361); **V698 đã apply akachat 10:13 VN 01/12 theo yêu cầu ("Apply ngay"; sổ `20261201031258`, không apply lại, md5 sổ = file; [biên nhận](../migrations/snapshots/engine-zalo-wrong-cause-v698/apply-receipt.json)); chưa deploy / build**.

## 1. "Thêm thành viên vào group" ra Z114 "Tham số không hợp lệ"

Đo chỉ đọc 01/12: bộ cũ 277 lượt (`auto_zalo_api_error_logs`, nhìn ngăn xếp biết lệnh nào hỏng), engine 542 lượt / 16 ngày. Z114 gộp ba nguyên nhân:

| Nguyên nhân | Hỏng ở đâu | Số đo | Xử lý mới |
|---|---|---|---|
| Không lấy được link của group vì tài khoản không ở trong group | Mọi data của chiến dịch, không tự hết | Bộ cũ 188 lượt / 29 cặp chiến dịch – tài khoản, 0 lượt thành công sau lượt hỏng đầu; engine 63328 416 / 416 từ 27/11 05:45 (Zalo báo tài khoản rời group đúng lúc đó) | **CFG21** (mới): dừng ngay ở data đầu, data về hàng đợi, không ghi lịch sử, không tính lượt |
| UID quét bằng tài khoản Zalo khác | Cả danh sách | 65686: 388 / 388 UID và cả group thuộc tài khoản 6162 | **DAT04**: data giữ lại, 4 data liền thì dừng; thêm loại này vào danh sách chặn lúc lưu |
| Data là chính tài khoản đang chạy | Một data | Bộ cũ 31 lượt, mỗi chiến dịch một lượt | **DAT03**: không gọi Zalo, không tính lượt |

Vì sao không lấy được link là do không ở trong group: 109 chiến dịch từng lấy được link đều có group trong danh sách group của tài khoản (hơn 40 chiến dịch chỉ là thành viên
thường, nên không phải do quyền); các chiến dịch hỏng thì group của tài khoản khác hoặc tài khoản đã rời; 3 trường hợp chạy lại được ngay sau khi vào lại group.

Câu cho khách:

- CFG21: "Không lấy được link của group cần thêm thành viên (CFG21)"; ghi chú chiến dịch "Không lấy được link của group cần thêm thành viên (CFG21). Kiểm tra tài khoản còn
  trong group không hoặc chọn lại group, rồi bấm Tiếp tục chiến dịch."
- DAT04 (riêng thao tác này): "Người này nằm trong danh sách quét bằng tài khoản Zalo khác nên tài khoản này không thêm vào group được. Hãy chọn lại tài khoản đã quét danh sách,
  hoặc quét lại danh sách bằng tài khoản này".
- DAT03: câu có sẵn "Không gửi cho chính tài khoản đang gửi (DAT03)".

Z114 không rơi vào ba trường hợp trên giữ như cũ (không dừng, không cộng chuỗi).

Cách nhận ra bước lấy link: Desktop / App Server gắn dấu lên đúng lệnh `getGroupLinkDetail` ([zaloGroupLinkError.ts](../src/main/services/zaloGroupLinkError.ts), không đổi câu / mã / lớp
lỗi nên bộ chạy cũ như trước); Fly: runtime trả lỗi gửi link của từng người trong `memberErrors`, nên 114 ở mức lệnh chỉ có thể là bước đọc / lấy link (không cần deploy `zalo_runtime`).

## 2. Gửi dạng chia sẻ: câu mất giờ "tạm ngưng tài khoản tới (NET01)"

V503 bỏ khoá của từng người khi một người trong lô lỗi, V659 đổi câu NET01 sang "… tạm ngưng tài khoản tới {until}" nên `{until}` trống. Nay giờ lấy theo thứ tự: khoá của kết quả đó,
giờ data được hẹn lại, khoá của lô; không có giờ nào (tài khoản không bị ngưng) thì in tên mã "Kết nối mạng bị gián đoạn (NET01)". Khoá, data, chuỗi lỗi, tạm dừng giữ nguyên.

## 3. Đọc hồ sơ hỏng vì hết phiên ra EXC06 thay vì Z600

63841 / tài khoản 13042 bị Zalo đá phiên, đọc hồ sơ ra "zpw_sek bị thiếu hoặc không đúng" mà engine báo EXC06 (giữ 4 data, dừng chiến dịch, tài khoản vẫn "đã đăng nhập").
`aka_agent_engine_classify_signal` nay đưa tín hiệu `profile_unavailable` có câu hết phiên ("zpw_sek …", "Chưa có session Zalo") về Z600: data về hàng đợi, tài khoản "chưa đăng nhập",
chiến dịch không dừng. Đọc hỏng kiểu khác vẫn EXC06. 5 ngày tới 01/12 chỉ có 4 lượt EXC06 thật, cả 4 là trường hợp này.

## Migration và thứ tự đưa lên

[V698](../migrations/migration_v698_engine_zalo_wrong_cause.sql) + [bản gỡ](../migrations/rollback_v698_engine_zalo_wrong_cause.sql), sinh bằng `node scripts/build-v698-sql.cjs` (md5 file
`e1eb4ee4750124bf81d6a2ee3352cda8`): thân `classify_signal` `bf0f2090…` → `e9942d85…`, `report_v1` `48f8cf81…` → `1b890b6b…`, `private.aka_agent_uid_guard_action` `a0b95d3e…` → `a6fd35c2…`;
thêm 1 `auto_error`, 2 chính sách, 1 luật tín hiệu (nguồn `v698`). Thay thân hàm nên PostgREST nạp lại schema: apply ngoài giờ cao điểm. 01/12 09:4x VN đã chạy riêng khối kiểm trước
trên production ở chế độ chỉ đọc: đạt; sổ chưa có 698.

1. ~~Apply V698~~ (xong): mục 2, mục 3 có hiệu lực ngay ở mọi bản app; đổi tài khoản về đúng thì data DAT04 của Thêm thành viên tự về hàng đợi.
2. Deploy ChatApi `worker` (cổng Fly + lõi), deploy API / Web (chặn lúc lưu), build Desktop / App Server (lõi, cổng, chặn lúc lưu). Bản có lõi mới chạy trước V698 thì tín hiệu
   mới rơi vào luật chung (data về hàng đợi, không đốt data), nhưng nên apply trước.

## Kiểm

- `CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/engine-v2-wrong-cause-v698-smoke.cjs` (18 nhóm): nguyên văn migration trên bản sao danh mục production (mọi tín hiệu × thao tác × pha trước / sau,
  gỡ, apply lại, kiểm trước từ chối), lõi + RPC thật cho ba nguyên nhân, lô chia sẻ trước / sau, cổng Desktop thật.
- Chạy lại đạt: uid-smoke 20, v581 19, v601 6, v687 19, v671 10, v515, v517, Desktop 12, App Server 12, ranh giới lõi, `campaign-outcome-engine-check-all.cjs`, chặn lúc lưu Desktop 11, hai typecheck, build.
- Bộ kịch bản sự cố `SCENARIO_FACEBOOK_MIGRATIONS=1 SCENARIO_V687=1 SCENARIO_V698=1`: 620 lượt, 3.054 lần gửi, 0 vi phạm mới, giống hệt lúc không bật V698.
- ChatApi `npm run verify` 3.467 đạt; WebApp 302 bài liên quan đạt.
- Luật chặn lúc lưu trên dữ liệu thật 45 ngày (chỉ đọc): 11.671 lượt thêm thành công 0 bị chặn, 292 lượt Z114 vì UID tài khoản khác bị chặn đủ 292; xét theo danh bạ có trước lúc tạo data thì
  1 / 11.755 lượt có thể bị chặn nhầm (hai tài khoản cùng nick mà hệ thống chưa nhận ra). Chiến dịch đang chờ bị ảnh hưởng: chỉ 65686.

Kiểm thêm 01/12 (anh hỏi "cần test thêm hay giả lập test gì ko"; chạy trên máy, production chỉ đọc):

- Danh mục production đọc 01/12 (`export-engine-catalog.cjs`): nguyên văn V698 chạy được, `V698_CATALOG=<tệp> … v698-smoke.cjs` đạt hết.
- So `report_v1` cũ / mới trên mọi mã lỗi × 6 thao tác × 3 pha × gửi thường / cả lô hỏng / lô có người được (`engine-v2-wrong-cause-v698-diff.cjs <danh mục> [--policies-after]`):
  5.070 và 5.100 ca, 0 khác biệt về data / khoá / chuỗi lỗi / tạm dừng / tài khoản; 72 ca đổi câu, đều là câu cũ thiếu giờ; 0 câu mới thiếu giờ.
- Phát lại 60 chuỗi Thêm thành viên thật 60 ngày qua lõi + RPC thật (`V698_SEQ=<tệp ngoài repo>`): trước mất 537 data, sau mất 36 (25 là chính tài khoản, 11 chưa rõ vì sao), 2.302 lượt
  thành công giữ nguyên, không chiến dịch đang chạy tốt nào bị dừng.
- Luật V679 với loại mới (kiểm lúc lưu, Tiếp tục, giữ data, trả data khi đổi tài khoản): `PG_MODULE_DIR=… node scripts/zalo-uid-account-guard/fuzz-round.cjs --seed N --v698`, 8 vòng sạch;
  bỏ V698 ra thì 4 / 5 vòng hỏng.
- Fly: `zcaAddMemberToGroup` thật → mã / chi tiết lỗi của `runtimeBridge` thật → cổng Fly, 9 ca đúng; tệp adapter đang chạy trên Fly (`972e138`) giống hệt `dev`.

Chưa chạy trên Zalo thật.

## Giới hạn

- 47954 (03/11, 10 lượt): 114 ở bước gửi link mà UID vẫn nằm trong danh bạ của chính tài khoản (nghi tài khoản app đã đổi sang nick Zalo khác): vẫn Z114, không dừng.

- Câu chặn lúc lưu dùng chung của V679 vẫn ghi "không gửi được".
- "Không lấy được link group Zalo", "Link group Zalo chưa được bật" và mã 164 giữ như cũ; 114 ở bước đọc thông tin group trên Desktop (chưa gặp) vẫn là Z114.
- Bộ chạy cũ không đổi.
