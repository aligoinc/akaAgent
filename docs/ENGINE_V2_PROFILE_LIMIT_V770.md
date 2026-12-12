# V770: Zalo giới hạn đọc hồ sơ lúc kiểm loại trừ gửi (12/12/2026)

Ca của khách: chiến dịch 75214 "Nhắn tin thành viên nhóm" (tổ chức 2635) bật loại trừ theo Nhóm data, sáng 12/12 dừng sau vài giây với câu "Chưa đọc được
hồ sơ Zalo của người nhận nên chưa kiểm tra được điều kiện loại trừ gửi (EXC06)", 4 người bị giữ "tạm dừng".

**Tình trạng: V770 đã apply akachat 12:38 VN 12/12/2026** theo yêu cầu ("ok apply luôn đi"; sổ `20261212053807`, md5 sổ = file `527961b5…`, không apply lại; API nạp lại schema 5,1 giây,
0 lỗi 5xx; [biên nhận](../migrations/snapshots/zalo-profile-limit-v770/apply-receipt.json)), có hiệu lực ở mọi bản app. Code merge `dev_3` qua [#991](https://github.com/aligoinc/akaAgent/pull/991) 12/12 theo yêu cầu ("mở pr rồi merge đi"), chưa build / deploy: phần câu "global ID" nằm ở
lõi nên chờ build Desktop / App Server và chép lõi sang ChatApi rồi deploy `worker`.

## Nguyên nhân

Loại trừ theo Nhóm data so người nhận bằng Zalo global ID. Chiến dịch theo UID phải đọc hồ sơ Zalo mới có mã này. Cả 13 lượt EXC06 ngày 12/12 đều là Zalo trả mã 221 "Vượt quá số
request cho phép" lúc đọc hồ sơ, tức Zalo đang giới hạn **tài khoản gửi**, không phải hồ sơ của từng người hỏng. Hai chỗ sai:

1. Nhóm loại trừ của khách do chính tài khoản đang gửi quét, nên mã Zalo trong nhóm so thẳng được, không cần đọc hồ sơ.
2. Giới hạn của tài khoản bị xử lý như lỗi của từng người: giữ người nhận, 4 người liền thì dừng chiến dịch. Chạy lại ngay thì hỏng tiếp 4 người nữa.

Số đo 14 ngày trên Fly: 18 tài khoản bị 221 khi đọc hồ sơ, 177 đợt. Khoảng 1/4 số đợt chỉ có 1 lần rồi đọc lại được; đợt từ 3 lần liền trở lên kéo dài trung vị 79 phút, 1/4 trên 4 giờ.

## Đổi gì (anh chốt qua hộp chọn 12/12: "Cả hai", "60 phút, không dừng", "Nói rõ vì loại trừ", "Chỉ hiện khi cần")

**Trong DB** ([V770](../migrations/migration_v770_zalo_profile_limit_exclusion.sql), [bản gỡ](../migrations/rollback_v770_zalo_profile_limit_exclusion.sql), sinh bằng `node scripts/build-v770-sql.cjs`):

| Trường hợp | Trước | Sau |
|---|---|---|
| Mọi Nhóm data loại trừ đều do Zalo đang gửi quét | Phải đọc hồ sơ | So thẳng mã Zalo, không cần đọc hồ sơ |
| Zalo giới hạn đọc hồ sơ (221), lần 1–2 | EXC06, giữ người nhận | Z221, người nhận về hàng đợi, nghỉ 5 phút rồi thử lại |
| Zalo giới hạn 3 lần liền trở lên | Lần 4 dừng chiến dịch | Nghỉ 60 phút rồi tự chạy tiếp, không dừng |
| Lỗi mạng / proxy lúc đọc hồ sơ | EXC06 | NET01 / NET02 như mọi bước khác |
| Hết phiên | Z600 | như cũ (V698) |
| Zalo không trả hồ sơ của người đó | EXC06 | như cũ (giữ data, 4 liền thì dừng; anh chốt 27/11) |

- Câu từng người: `Zalo đang giới hạn tài khoản nên chưa kiểm tra được người này có thuộc danh sách loại trừ không (Z221)`. Ghi chú chiến dịch:
  `⏳ Zalo đang giới hạn tài khoản nên chưa kiểm tra được danh sách loại trừ, chạy tiếp lúc 12:36 12/12 (Z221)`. Câu từng người không ghi giờ vì 2 lần đầu nghỉ 5 phút, từ lần 3 nghỉ
  60 phút; ghi chú ghi giờ thật.
- Trong lúc nghỉ, mọi chiến dịch dùng cùng thao tác nhắn tin (người lạ hoặc bạn bè) của tài khoản đó cũng chờ. Không tính lượt.
- Chốt an toàn cho "so thẳng mã Zalo": mã Zalo gắn theo tài khoản gửi, mà 66 / 2.657 tài khoản đã đổi sang Zalo khác sau khi tạo. Người được lưu **trước** khi Zalo đang gửi xuất hiện
  (`zalo_accounts` / `chat_zalo_account`.`created_at`) không tính là so được, vẫn phải đọc hồ sơ như cũ. Không có mốc thì cũng như cũ.
- Nhóm loại trừ quét bằng Zalo khác (phần lớn nhóm đang dùng) vẫn phải đọc hồ sơ; lúc Zalo giới hạn thì phần nghỉ che.
- Thân hàm: `private.aka_agent_send_exclusion_match` `1fdc5961…` → `3b04a73c…`, `aka_agent_engine_classify_signal` `4af5d0ff…` → `d5701bf0…`; thêm mã `err_engine_zalo_profile_limited`
  và 2 dòng chính sách (nguồn `v770`). Nghỉ 60 phút dùng cơ chế "đủ ngưỡng thì nghỉ" của V762, không đụng `aka_agent_engine_report_v1`.

**Trong lõi** (`messagePhone.ts`, `share.ts`): bỏ dòng "Không lấy được Zalo global ID; vẫn tiếp tục gửi…". Chỉ khi tin vẫn được gửi và chiến dịch có link từ chối nhận tin mới in
`Chưa tạo được link từ chối nhận tin cho người này, tin vẫn được gửi.` Gửi dạng chia sẻ không có link nên không in gì, câu lỗi gốc chỉ ghi vào vết (`share_profile_read_failed`).

## Giới hạn đã biết

- Sau vài lần 221 mà gặp ngay một lỗi khác có ngưỡng dừng (ví dụ lỗi mạng, ngưỡng 4) thì chuỗi cộng dồn có thể làm chiến dịch dừng sớm hơn (như FB59 của V762).
- Gửi dạng chia sẻ thiếu global ID vẫn ra EXC02; runtime Fly chưa sẵn sàng lúc đọc hồ sơ vẫn ra EXC06; danh sách Zalo ID (V676) chưa có chốt "đổi sang Zalo khác". Bộ chạy cũ giữ câu
  "global ID" cũ.

## Thứ tự đưa lên

1. ~~Apply V770~~ (xong 12/12).
2. Build Desktop / App Server, chép lõi sang ChatApi (`scripts/sync-campaign-engine.cjs`), deploy `worker`: chỉ để đổi dòng "global ID". Không phụ thuộc V770.
3. Người đang bị giữ với EXC06 không tự về hàng đợi: đặt `status = 'chờ xử lý', note = NULL` cho đúng các dòng "tạm dừng" có ghi chú EXC06, sau khi khách đồng ý và chiến dịch có lại loại trừ.

## Kiểm

- `CHAT_REPO=<akaAgentChatApi> LC_ALL=C [V770_CATALOG=<tệp>] node scripts/engine-v2-profile-limit-v770-smoke.cjs` (13 nhóm): nguyên tệp migration trên bản sao danh mục production đọc 12:28 VN
  12/12 (có V765 + V769), 6.402 tổ hợp tín hiệu trước / sau chỉ đổi đúng các ca đọc hồ sơ, gỡ / apply lại; lõi thật dựng lại ca của khách, giới hạn kéo dài, lẻ tẻ, giữa chừng.
- `CHAT_REPO=… LC_ALL=C node scripts/send-exclusion-v770-smoke.cjs` (57 ca, có 400 ca ngẫu nhiên). Bộ loại trừ cũ trên thân V770: `node -r ./scripts/send-exclusion-v770-preload.cjs
  scripts/send-exclusion-v657-smoke.cjs` (21), `-v654-smoke` (18), `-v657-fuzz` (8 vòng sạch).
- Bộ kịch bản sự cố: `SCENARIO_V581=1 SCENARIO_V687=1 SCENARIO_V698=1 SCENARIO_V759=1 SCENARIO_V762=1 SCENARIO_V764=1 SCENARIO_V770=1 SCENARIO_PROFILE_221=0.6 node scripts/engine-v2-scenarios/run.cjs`
  tiêm chuỗi 221 vào chiến dịch theo UID (bất biến I17): 5 lượt ngẫu nhiên (seed 11, 12, 13, 21, 22), hơn 6.000 lượt chạy, 0 vi phạm mới. Không tiêm thì cùng số lượt, cùng số lần gửi với lúc chưa có V770.
- Phát lại chỉ đọc 27/11 → 12/12: 20 lượt đọc hồ sơ hỏng = 13 lượt 221, 5 lượt hết phiên, 2 lượt "Zalo không trả hồ sơ".
