# Nhắn tin theo SĐT: không gửi cho người tài khoản đã chặn — phương án

Tình trạng 10/12/2026: **anh chốt cả 5 câu ở mục 8 theo đề xuất rồi bảo "Code tầng 1": tầng 1 đã code (V753, nhánh
`claude/zalo-blocked-phone`, chưa commit, chưa apply), tầng 2 và form chưa làm; chi tiết ở mục 9.** Anh yêu cầu "Lên phương án SĐT" sau khi kiểm thấy
tính năng [V729](ZALO_BLOCKED_BY_ACCOUNT_EXCLUSION_PLAN.md) đã có cho Nhắn tin bạn bè / thành viên nhóm / khách hàng cũ nhưng chưa
có cho Nhắn tin theo SĐT (07/12 anh chốt "tạm thời chưa áp dụng"). Số đo ở mục 2 đọc chỉ đọc trên akachat chiều 10/12. Câu chờ anh
chốt ở mục 8.

"Người tài khoản đã chặn" giữ đúng nghĩa của V729: người mà tài khoản Zalo gửi đã chặn (cờ `isBlocked` Zalo trả khi đọc danh sách
bạn bè / hồ sơ), không phải người đã chặn tài khoản gửi.

## 1. Yêu cầu

Chiến dịch "Nhắn tin theo SĐT" có ô "Không gửi tin đến Zalo đã bị tài khoản chặn" như ba loại kia: đang tích thì người tài khoản đã
chặn không được nhắn tin / kết bạn.

## 2. Hiện trạng

### 2.1 Vì sao SĐT khó hơn ba loại kia

- Lúc lưu, data chỉ có SĐT; Zalo ID / Global ID chỉ có sau bước Tìm SĐT lúc chạy. Bộ lọc V729 lúc lưu so theo Zalo ID nên không dùng
  được.
- **Tìm SĐT không trả cờ chặn.** Đọc `data.target.raw` của 300 lượt Tìm SĐT thành công gần nhất: chỉ có `uid`, `globalId`,
  `display_name`, `zalo_name`, `avatar`, `cover`, `status`, `gender`, `dob`, `sdob`, `bizPkg`, `isEnterpriseAccount` (zca-js
  `findUser` trả kiểu `UserBasic`, không có `isBlocked`). Muốn biết người đó có bị chặn thì phải tra danh sách chặn app đã lưu
  (`zalo_users.is_blocked`, `chat_zalo_account_user.is_blocked`), hoặc gọi thêm `getUserInfo` cho từng người (thêm một lệnh Zalo mỗi
  data, em không đề xuất).

### 2.2 Người bị chặn app đang biết

| Nguồn | Dòng | Tài khoản |
|---|---|---|
| `zalo_users.is_blocked = 1` | 632 (cả 632 có Global ID tin được; 534 là bạn bè) | 225 |
| `chat_zalo_account_user.is_blocked` (tổ chức có akaChat) | 530 (526 có Global ID) | 147 |

Gộp lại khoảng 1.139 cặp (tài khoản, người bị chặn). Biết được SĐT **trước khi tra số**: 264 cặp (23%): 143 có SĐT ngay trong hồ sơ
đã lưu (`phone_number`), 178 tra được qua bảng đối chiếu SĐT → Global ID (`private.auto_zalo_phone_identity` của V657, 2,27 triệu
SĐT, cập nhật mỗi phút).

### 2.3 Chiến dịch SĐT có gửi trúng người bị chặn không

Chỉ đo được phần người bị chặn biết SĐT (mục 2.2), nên đây là cận dưới:

| Loại chiến dịch | Dòng data trùng người tài khoản đang chặn | Người | Chiến dịch | 60 ngày | Đang chờ gửi |
|---|---|---|---|---|---|
| Nhắn tin theo SĐT | 62 | 33 | 49 | 43 | 16 |

Kết quả các dòng đó: Tìm SĐT 44 thành công; nhắn tin 41 thành công, 1 Z127; kết bạn 11 thành công, 3 bị từ chối. DB không ghi lúc
nào người đó bị chặn nên **chưa biết** tin gửi trước hay sau khi chặn, và vẫn chưa biết Zalo trả gì khi gửi cho người đang bị chặn
(việc thử số 2 ở mục 6 của phương án V729).

### 2.4 Chiến dịch SĐT chạy bằng bộ nào

Trong ~1,5 ngày tới chiều 10/12: 1.940 chiến dịch SĐT có lượt Tìm SĐT, 1.825 (94%) chạy engine v2 (Desktop, VPS, Fly), 115 chạy bộ
cũ (Desktop bản cũ).

Mẫu 9.271 data đang chờ của 400 chiến dịch SĐT tạo trong 30 ngày: 49% SĐT đã có Global ID trong bảng đối chiếu trước khi tra số.

### 2.5 Chỗ có sẵn để gắn vào

- **Bước lọc đầu tiên của loại trừ gửi (V657)**: hàm nhận lượt engine v2 gọi `private.aka_agent_send_exclusion_precheck_on` /
  `_precheck` trước mọi lần gọi Zalo, data khớp thì chuyển "tạm dừng" kèm ghi chú, lõi in "⏸️ Bỏ qua …", không tính lượt, không
  nghỉ. Đã chạy trên mọi bản lõi engine v2 đang dùng. Hai hàm này nằm ngoài thân hàm nhận lượt, sửa chúng không phải thay
  `aka_agent_engine_claim_target_v1`.
- **Cổng từ chối nhận tin sau Tìm SĐT** (bước `opt_out` của lõi): đã có UID + Global ID chính xác của người nhận, đã gọi DB mỗi
  data. Nhưng kết quả của cổng này là câu "từ chối nhận tin" viết cứng trong lõi, nên không mượn được cho người bị chặn: phải sửa lõi.
- Mã công khai còn trống: EXC07 (EXC01–EXC06 đã dùng).

## 3. Thiết kế đề xuất

Hai tầng, tầng 1 chỉ đổi DB, tầng 2 cần phát hành app.

### 3.1 Tầng 1: trước khi tra số (chỉ DB)

Mở rộng bước lọc đầu tiên của V657 cho "Nhắn tin theo SĐT" khi ô đang tích (`extra_settings.zaloSkipBlockedByAccount` khác `false`;
chưa có khoá = tích, như ba loại kia và như bạn bè "toàn bộ / theo tag"):

- `precheck_on` trả đúng thêm khi: loại `zalo_message_phone`, ô đang tích, công tắc `campaign.skip_blocked_by_account` không tắt, và
  tài khoản gửi (cộng các tài khoản cùng nick, `private.aka_agent_zalo_same_nick_accounts`) có ít nhất một người bị chặn. Tài khoản
  không chặn ai (phần lớn) thì dừng ở một lần tra chỉ mục `idx_zalo_users_account_blocked` / `idx_chat_zalo_account_user_blocked`.
- `precheck` coi data là người bị chặn khi một trong ba khớp:
  1. SĐT của data (chuẩn hoá `normalize_phone`) bằng SĐT trong hồ sơ của người bị chặn;
  2. SĐT → Global ID (bảng đối chiếu V657) bằng Global ID tin được của người bị chặn (`private.aka_agent_zalo_user_gid_trusted`, V668);
  3. data đã có UID từ lần chạy trước (bước Tìm SĐT ghi lại UID vào data) và UID đó bị chặn.
- Khớp thì data "tạm dừng", ghi chú "Không gửi vì tài khoản đã chặn người này." (câu anh đã duyệt 07/12), tiến trình
  "⏸️ Bỏ qua <tên>: Không gửi vì tài khoản đã chặn người này.". Không gọi Zalo, **không tốn lượt Tìm SĐT**, không tính lượt, không
  nghỉ, không cộng chuỗi lỗi. Cả nhắn tin, kết bạn, kiêm SMS của data đó đều không chạy (như loại trừ gửi).
- Kiểm lỗi thì như chưa biết (chạy như thường), như V657.

Có hiệu lực ngay khi apply với mọi nơi chạy engine v2 (Desktop ≥ 9.6.0, VPS, Fly), không cần phát hành app. Bộ cũ chỉ gọi bước này
khi chiến dịch có cấu hình loại trừ (app tự xét), nên 6% chiến dịch bộ cũ gần như không được lọc.

Phủ: chỉ người bị chặn mà app biết SĐT trước khi tra số (23% số cặp ở mục 2.2). Người bị chặn có SĐT chưa từng tra thành công ở đâu
thì tầng 1 không nhận ra.

### 3.2 Tầng 2: sau khi tra số (sửa lõi engine)

Sau Tìm SĐT, lõi có UID của đúng tài khoản gửi và Global ID: so với danh sách chặn của tài khoản là chính xác, phủ mọi người bị chặn
app đang biết.

- Lõi đọc danh sách chặn của tài khoản **một lần mỗi lượt** (RPC mới theo lease, trả các UID / Global ID bị chặn, thường 0–30 người),
  giữ trong lượt và so trên máy sau bước Tìm SĐT. Không thêm lần gọi DB cho từng data.
- Khớp thì báo tín hiệu engine mới `target_blocked_by_account` → mã EXC07 (dự kiến) với chính sách như EXC01: data "tạm dừng" kèm ghi
  chú như tầng 1, không tính lượt, không cộng chuỗi, không khoá thao tác, chạy tiếp data sau. Bước nhắn tin / kết bạn không chạy.
- Đọc danh sách lỗi thì vẫn gửi (như tầng 1 lỗi), không báo khách.
- Dòng lịch sử của Tìm SĐT vẫn ghi như thường (tra số đã chạy thật).

Cần: sửa lõi `packages/campaign-engine` (bước sau `lookup` trong `messagePhone.ts`, cổng mới cho Desktop `desktopZaloPort.ts` và Fly),
chép lõi sang ChatApi, build Desktop / App Server, deploy `worker` Fly; DB: RPC đọc danh sách chặn theo lease, mã EXC07, chính sách,
luật tín hiệu. Desktop bản cũ không có tầng 2, chỉ có tầng 1.

### 3.3 Form

- Ô chọn hiện ở "Nhắn tin theo SĐT" (Desktop form thường + form Agent, Web, iOS), tích sẵn.
- Đề xuất **không lọc lúc lưu**, chỉ lọc lúc chạy (như bạn bè "toàn bộ / theo tag"): lúc lưu chỉ biết một phần người bị chặn (mục
  2.2), còn lúc chạy biết đủ hơn (tầng 2) và bắt được cả người bị chặn sau khi lưu chiến dịch. Dưới ô có một dòng giải thích (câu chờ
  duyệt, mục 8). Không thêm chế độ mới cho hàm kiểm lúc lưu của V729.
- Trong hợp đồng dùng chung `campaignBlockedTargets.ts` (sửa ở WebApp trước rồi chép sang Desktop): thêm SĐT vào nhóm "lọc lúc chạy"
  (`blockedTargetsAtRun`), không thêm vào danh sách lọc lúc lưu (`BLOCKED_TARGETS_ACTIONS` / `private.aka_agent_blocked_target_action`).

### 3.4 Công tắc

Dùng lại `campaign.skip_blocked_by_account` của V729 (thiếu dòng = bật): `off` tắt cả tầng 1 lẫn tầng 2 (tầng 2 đọc công tắc trong RPC
danh sách chặn). Khác với bạn bè "toàn bộ / theo tag" (lọc trên máy từ cờ Zalo trả, công tắc không tắt được).

## 4. Phần việc

| Phần | Việc |
|---|---|
| DB tầng 1 | Thay thân `private.aka_agent_send_exclusion_precheck_on` / `_precheck` (dựng trên thân production đọc lúc viết, kiểm md5), hàm phụ lấy người bị chặn của tài khoản theo SĐT / Global ID / UID. Không thay hàm nhận lượt. Thay hàm làm PostgREST nạp lại schema: apply ngoài giờ làm việc. |
| DB tầng 2 | RPC đọc danh sách chặn theo lease (chỉ `aka_agent_desktop` / `aka_agent_chat_api`), dòng `auto_error` EXC07, chính sách, luật tín hiệu. Chỉ thêm, không thay hàm cũ. |
| Lõi engine | Bước kiểm sau `lookup` trong `messagePhone.ts`, cổng `blockedPeople` tuỳ chọn (nơi chạy chưa có thì bỏ qua); chép sang ChatApi bằng `scripts/sync-campaign-engine.cjs`. |
| Desktop | Cổng Desktop gọi RPC mới; ô chọn hiện cho SĐT ở hai form; bản chép hợp đồng dùng chung. |
| ChatApi | Cổng Fly gọi RPC mới; deploy `worker`. |
| WebApp | Hợp đồng dùng chung, ô chọn Web + iOS cho SĐT; API không đổi (không lọc lúc lưu). |

## 5. Giới hạn

- App chỉ biết người bị chặn sau khi đã đọc danh sách bạn bè hoặc hồ sơ của người đó (như V729). Người lạ bị chặn mà app chưa từng
  đọc hồ sơ thì không lọc được. Tìm SĐT không giúp được vì không trả cờ chặn.
- Khách bỏ chặn trên Zalo thì app vẫn coi là đang chặn tới lần đọc lại danh sách bạn bè; data đã "tạm dừng" khách tự mở lại.
- Bộ cũ (6% chiến dịch SĐT, Desktop bản cũ) gần như không được lọc.
- Chưa biết Zalo trả gì khi gửi cho người đang bị chặn; không ảnh hưởng thiết kế (bỏ qua trước khi gửi), chỉ ảnh hưởng ước tác dụng.

## 6. Kiểm thử

- DB tầng 1: Postgres cục bộ với bảng + hàm thật của production (như `scripts/zalo-blocked-by-account/fixture.sql`): ba cách khớp,
  tài khoản cùng nick, bảng Chat, Global ID không tin được thì không dùng, ô bỏ tích, công tắc tắt, tài khoản không chặn ai thì không
  tra gì thêm; bộ kiểm V657 / V666 / V676 chạy lại trên thân mới vẫn đạt (loại trừ gửi cũ không đổi).
- Chạy thử thân mới trên production trong giao dịch tự huỷ với data đang chờ thật (16 dòng ở mục 2.3 phải bị bỏ, không dòng nào khác),
  đo thời gian một lần nhận lượt của tài khoản có / không có người bị chặn.
- Lõi tầng 2: bài kiểm lõi + bộ kịch bản engine v2 (có bật cổng mới, nơi chạy chưa có cổng), bộ lập lịch Desktop thật + Zalo giả, Fly
  bằng bộ chạy thật của ChatApi.
- Form: bài kiểm giao diện hai form Desktop (ô hiện ở SĐT, câu dưới ô), Web e2e.

## 7. Thứ tự đưa lên

1. Tầng 1: migration (ngoài giờ làm việc). Có tác dụng ngay với chiến dịch SĐT đang có (chưa có khoá = tích).
2. Tầng 2: migration chỉ thêm → lõi + Desktop + App Server build, chép lõi sang ChatApi, deploy `worker`.
3. Form: deploy Web, phát hành Desktop / iOS (khách mới bỏ tích được).

Gỡ: công tắc `off` (có hiệu lực ngay); gỡ hẳn tầng 1 thì trả thân hai hàm V657 cũ.

## 8. Câu chờ anh chốt

1. **Làm mấy tầng.** Em đề xuất làm cả hai: tầng 1 trước (chỉ DB, không tốn lượt Tìm SĐT cho người đã biết bị chặn), tầng 2 sau
   (phủ đủ người bị chặn app biết, cần phát hành). Chỉ tầng 1 thì phủ khoảng 23% số người bị chặn.
2. **Chiến dịch SĐT đang có.** Em đề xuất áp ngay khi apply (chưa có khoá = tích), như bạn bè "toàn bộ / theo tag" và như câu 4 anh
   chốt 07/12. Khách chỉ bỏ tích được khi có bản Web / Desktop / iOS mới. Lựa chọn khác: chỉ chiến dịch lưu bằng bản mới.
3. **Lọc lúc lưu.** Em đề xuất không lọc lúc lưu, chỉ lọc lúc chạy (mục 3.3). Lựa chọn khác: lúc lưu bỏ thêm những SĐT biết chắc là
   người bị chặn (phải thêm chế độ theo SĐT cho hàm kiểm V729 và API / Desktop).
4. **Kết bạn và kiêm SMS của data bị bỏ.** Em đề xuất bỏ cả data (không nhắn tin, không kết bạn, không SMS), như loại trừ gửi. Lựa chọn
   khác: chỉ bỏ nhắn tin.
5. **Câu cho khách** (chưa duyệt; câu ô chọn và ghi chú data dùng lại câu đã duyệt 07/12):
   - Dưới ô, ở Nhắn tin theo SĐT: "Người tài khoản đã chặn sẽ được bỏ lúc chạy, trước khi tìm SĐT hoặc ngay sau khi tìm thấy."
   - Tên mã EXC07 (tầng 2): "Bỏ qua vì tài khoản đã chặn người này"

Anh chốt 10/12/2026 ("Theo đề xuất"): làm cả hai tầng, tầng 1 trước; áp ngay cho chiến dịch SĐT đang có; không lọc lúc lưu, chỉ lọc
lúc chạy; bỏ cả data (không nhắn tin, không kết bạn, không kiêm SMS); hai câu cho khách ở câu 5 như trên.

## 9. Tình trạng code tầng 1 (10/12/2026)

Anh: "Code tầng 1". Nhánh `claude/zalo-blocked-phone` (worktree `.claude/worktrees/zalo-blocked-phone`), **cùng PR #969, chưa apply**.

| Phần | Ở đâu |
|---|---|
| Migration + bản gỡ | [migration_v753_zalo_blocked_phone_precheck.sql](../migrations/migration_v753_zalo_blocked_phone_precheck.sql), [rollback_v753_…](../migrations/rollback_v753_zalo_blocked_phone_precheck.sql), sinh bằng `node scripts/build-v753-sql.cjs` từ thân production đọc 10/12/2026 (`scripts/fixtures/zalo-blocked-phone-v753/`) |
| Bài kiểm | `PG_MODULE_DIR=<có node_modules/pg> LC_ALL=C node scripts/zalo-blocked-phone/v753-smoke.cjs` (61); bộ loại trừ cũ chạy trên thân V753: `… node -r ./scripts/send-exclusion-v753-preload.cjs scripts/send-exclusion-v657-smoke.cjs` (21), `… scripts/send-exclusion-v657-fuzz.cjs --seed 7` (sạch) |

V753 (chỉ hàm, không đổi bảng, không thay hàm nhận lượt / hàm của bộ cũ):

- Hàm mới `private.aka_agent_send_exclusion_list_on` = thân `precheck_on` cũ chép nguyên văn (loại trừ theo danh sách / Nhóm data /
  chiến dịch, V657).
- Hàm mới `private.aka_agent_blocked_phone_on` (bật hay không) và `private.aka_agent_blocked_phone_match` (trả ghi chú khi data là
  người bị chặn), luật ở mục 3.1. Ba hàm mới chỉ `postgres` gọi được.
- `precheck_on` mới = phần loại trừ cũ HOẶC phần người bị chặn; `precheck` mới xét phần loại trừ trước (giữ nguyên), rồi người bị chặn.
  Phần V753 lỗi thì coi như tắt / chưa biết, không ném lỗi ra hàm nhận lượt, không làm hỏng phần loại trừ.
- md5 `pg_get_functiondef`: `precheck_on` `ee9caad6…` → `472c39c4…`, `precheck` `45aab712…` → `f5341253…`. Migration dừng khi thân,
  chủ, quyền, cấu hình của hai hàm khác bản đã đọc, khi thiếu hàm / bảng / cột / chỉ mục cần dùng, hoặc khi sổ đã có V753.
- Áp cả chiến dịch SĐT chạy bằng Nhóm data (lọc lúc chạy, không phụ thuộc nguồn data); ô bỏ tích là khoá JSON `false` như V729
  (chuỗi `"false"` vẫn tính là tích).

Chạy thử trên production 10/12/2026 (giao dịch huỷ, bản sao hàm trong `pg_temp`, không thay hàm thật): 3.759 chiến dịch SĐT chưa xoá
đang chờ / chạy / tạm dừng, 155 chiến dịch (108 tài khoản) bật phần V753. Trong 176.201 data đang chờ của 155 chiến dịch đó, 5 data
(2 chiến dịch) là người bị chặn: 3 khớp SĐT hồ sơ, 4 khớp Global ID qua bảng đối chiếu (một data khớp cả hai). Đếm lại bằng một câu viết
độc lập ra đúng 5 data đó; chạy hàm trên mẫu 12.540 data (100 data đầu hàng đợi mỗi chiến dịch + 5 data trên) cũng chỉ ra 5 data đó.
Một lần kiểm trung bình 0,76 ms, p99 1,9 ms, chậm nhất 22,7 ms (lần đầu đọc đĩa); `precheck_on` trung bình 0,25 ms.

Khi apply: 5 data trên chuyển "tạm dừng" ở lượt nhận kế tiếp của chiến dịch. Thay hàm làm PostgREST nạp lại schema: apply ngoài giờ
làm việc. Tắt nhanh không DDL: `campaign.skip_blocked_by_account` = `off` (tắt cả bộ lọc lúc lưu của V729).

## 10. Tình trạng code tầng 2 + form (10/12/2026)

Anh: "làm tầng 2 luôn đi, làm cho hoàn chỉnh luôn đi". **PR mở 10/12/2026 ("Commit và mở PR"): aligoinc/akaAgent#969 vào `dev_3`, aligoinc/akaAgentWebApp#403 vào `dev_1`, aligoinc/akaAgentChatApi#262 vào `dev`; đã merge 10/12/2026 ("merge luôn"). V753 đã apply 17:31:50 VN, V754 17:32:02 VN 10/12/2026 ("apply luôn đi"; biên nhận `migrations/snapshots/zalo-blocked-phone-v753-v754/apply-receipt.json`). Chưa deploy / build.** Ba nhánh:

| Repo | Nhánh / worktree | Phần |
|---|---|---|
| akaAgent | `claude/zalo-blocked-phone`, `.claude/worktrees/zalo-blocked-phone` | V754, lõi engine, cổng Desktop / App Server, form Desktop |
| akaAgentWebApp | `claude/zalo-blocked-phone` từ `dev_1`, `../akaAgentWebApp-zalo-blocked-phone` | hợp đồng dùng chung, ô Web / iOS, API |
| akaAgentChatApi | `feat/zalo-blocked-phone` từ `dev`, `../akaAgentChatApi-zalo-blocked-phone` | cổng Fly, lõi chép lại |

**DB [V754](../migrations/migration_v754_zalo_blocked_phone_after_lookup.sql)** (+ bản gỡ; sinh bằng `node scripts/build-v754-sql.cjs`,
`--check` so file; phải apply SAU V753, migration tự dừng khi sổ chưa có V753 hoặc thiếu hàm `private.aka_agent_blocked_phone_on`):

- Mã `err_engine_blocked_by_account` (EXC07, tên "Người nhận đã bị tài khoản chặn", tên cho khách "Bỏ qua vì tài khoản đã chặn người
  này"), chính sách chép nguyên EXC01 (data "tạm dừng" kèm ghi chú, không tính lượt, không cộng chuỗi, không khoá, chạy tiếp), luật tín
  hiệu `engine` / `blocked_by_account`. Chỉ thêm dòng, không đổi dòng nào đang có.
- RPC `public.aka_agent_engine_blocked_people_v1(target_run_id, lease_token)` (xác thực theo lease như V504; Desktop, ChatApi,
  service_role): `enabled: false` khi chiến dịch không bật (cùng điều kiện tầng 1: `blocked_phone_on`), không thì Zalo ID + Global ID
  (chỉ Global ID tin được) người bị chặn của tài khoản và tài khoản cùng nick, từ `zalo_users` và bảng Chat, tối đa 5.000 mỗi danh sách.
  Đo production 10/12 (chỉ đọc): tài khoản chặn nhiều nhất 58 người (`zalo_users`), 28 người (Chat).
- Tạo hàm làm PostgREST nạp lại schema: apply ngoài giờ làm việc, cùng đêm với V753.

**Lõi** (`packages/campaign-engine`): [blockedPeople.ts](../packages/campaign-engine/src/zalo/blockedPeople.ts) đọc danh sách một lần mỗi
lượt (giữ 10 phút theo lease), so ở đầu bước `opt_out` của "Nhắn tin theo SĐT" (ngay sau Tìm SĐT, trước kiểm từ chối nhận tin): khớp
Zalo ID (chuẩn hoá như V679) hoặc Global ID thì báo tín hiệu `blocked_by_account` (pha trước khi gửi), nhắn tin / kết bạn / kiêm SMS
không chạy, dòng tiến trình "🚫 Bỏ qua "<SĐT>": Không gửi vì tài khoản đã chặn người này. (EXC07)". Chỉ khi có nhắn tin và ô không bỏ
tích (như tầng 1). Đọc lỗi / treo (tối đa 15 giây và một phần ba thời gian còn lại của bước) thì ghi vết `blocked_people_failed` rồi
gửi như thường, không đọc lại tới hết 1 phút. Nơi chạy chưa có cổng (bản cũ) thì không kiểm.

**Cổng**: Desktop / App Server `desktopZaloPort.ts` → `engineBlockedPeople` ([desktopEngineData.ts](../src/main/engineAdapters/desktopEngineData.ts));
Fly: ChatApi `CampaignEngineRepository.blockedPeople` + `flyZaloPort.ts` (kho chưa có hàm thì cổng không có bước này).

**Form** (hợp đồng `campaignBlockedTargets.ts` sửa ở WebApp rồi chép nguyên văn sang Desktop): thêm `BLOCKED_TARGETS_RUN_ACTIONS =
['zalo_message_phone']` (loại chỉ lọc lúc chạy). Ô hiện ở SĐT kể cả khi chạy bằng Nhóm data; `blockedTargetsAtRun` đúng nên không lọc
lúc lưu, không hỏi khi lưu bản sửa, không lọc khi Thêm data; dưới ô là câu anh duyệt "Người tài khoản đã chặn sẽ được bỏ lúc chạy,
trước khi tìm SĐT hoặc ngay sau khi tìm thấy." và dòng "Tài khoản X đang chặn N người." (IPC Desktop / API Web chỉ hỏi tổng của tài
khoản, không gửi danh sách SĐT). Lưu khoá `zaloSkipBlockedByAccount` ở Desktop (form thường + Agent), Web, iOS.

Kiểm (10/12):

- `CHAT_REPO=<akaAgentChatApi> LC_ALL=C node scripts/zalo-blocked-phone/v754-smoke.cjs` (11 nhóm: lõi thật + RPC thật trên PG17 với
  chuỗi engine, bảng Zalo / Chat và hàm thật của production; chặn theo Zalo ID / Global ID Chat / tài khoản cùng nick, bỏ tích, chỉ kết
  bạn, công tắc off, cổng thiếu / lỗi / treo, lease sai, gỡ và apply lại).
- `WEBAPP_REPO=… node scripts/zalo-blocked-by-account/desktop-smoke.cjs` (8, có ca SĐT), hai typecheck Desktop.
- WebApp: typecheck mọi gói; `campaignBlockedTargets.test.ts`, `submission.test.ts`, `CampaignBlockedTargetsOption.test.tsx`,
  `aka-agent-control.service.test.ts`, `CampaignFormPage.test.tsx` (bài "loading/retrying" sửa để bấm đúng nút "Thử lại" của bảng).
- ChatApi: `flyZaloPort.test.ts` (2 ca mới), `npm run verify`; lõi chép bằng `scripts/sync-campaign-engine.cjs` (`--check` khớp 70 file).

Thứ tự đưa lên: apply V753 rồi V754 (một đêm, ngoài giờ) → deploy ChatApi `worker` (lõi + cổng Fly) → deploy API / Web → build Desktop +
App Server → phát hành iOS. Lõi / cổng chạy trước V754 thì đọc danh sách lỗi và gửi như thường (không hỏng gì). Gỡ tầng 2: bản gỡ V754
(lõi gặp lỗi đọc thì gửi như thường); tắt cả hai tầng không DDL: `campaign.skip_blocked_by_account` = `off`.

## 11. Hiệu năng (10/12/2026)

Anh: "với những cái liên quan tới chạy phải cần đánh giá hiệu năng nữa". Hai chỗ nằm trên đường chạy: phần V753 thêm vào hàm nhận lượt
(mọi lần nhận data của chiến dịch SĐT) và RPC V754 (một lần mỗi lượt). Lõi chỉ so trong bộ nhớ.

**Production** (chỉ đọc, bản sao hàm trong `pg_temp`, giao dịch huỷ; [v753-v754-prod-perf.sql](../scripts/zalo-blocked-phone/v753-v754-prod-perf.sql)):

| Đo | Số lần | Trung bình | p99 | Chậm nhất |
|---|---|---|---|---|
| `precheck_on` hiện có (V657), mọi chiến dịch SĐT | 3.757 | 0,08–0,09 ms | 0,14 ms | 1,9 ms |
| `blocked_phone_on` thêm vào, mọi chiến dịch SĐT | 3.757 | 0,20–0,26 ms | 0,56–0,67 ms | 8,3 ms (lần đầu) |
| `blocked_phone_match`, 20 data đầu mỗi chiến dịch bật | 2.781 | 0,73 ms | 1,44 ms | 13,3 ms |
| Danh sách V754 (phần đọc, không tính xác thực), 108 tài khoản bật | 108 | 0,40 ms | 0,90 ms | 0,98 ms |

- Nhịp thật 3 ngày tới 10/12: chiến dịch SĐT nhận tối đa 19.372 data / giờ (Desktop 28%, Fly 29%, VPS 44%), 2.836 lượt / giờ. Hàm nhận
  lượt hiện trung bình 19–30 ms. V753 thêm ~0,2 ms mỗi lần nhận (+1%), chiến dịch đang bật (155 / 3.757) thêm ~1 ms (+3–5%). Giờ cao
  nhất: ~4 giây DB mỗi giờ, kể cả khi mọi chiến dịch đều bật cũng dưới 25 giây mỗi giờ (< 0,01 core).
- V754: lõi gọi một lần mỗi lượt cho mọi chiến dịch SĐT có nhắn tin (cả tài khoản không chặn ai, DB trả `enabled: false`): giờ cao
  nhất ~2.836 lần (0,8 lần / giây), thêm ~0,08% số request REST của hệ thống; mỗi lần ~1 ms trong DB.
- Tài khoản chặn nhiều nhất hôm nay: 58 người (`zalo_users`), 28 người (Chat).

**Cục bộ, mức xấu nhất** (`… v754-smoke.cjs --perf`: PG17, nền 300.000 dòng `zalo_users`, tài khoản chặn 5.000 người ở `zalo_users` +
5.000 ở bảng Chat + 50.000 người không chặn):

| Đo | Tài khoản không chặn ai | Chặn 3 người | Chặn 5.000 + 5.000 |
|---|---|---|---|
| `blocked_phone_on` (mỗi lần nhận) | 0,32 ms | 0,05 ms | 0,12 ms |
| `blocked_phone_match` (mỗi data ứng viên) | 0,32 ms | 0,48 ms | 22 ms (p99 30 ms) |
| RPC V754 nối tiếp | 0,76 ms | | 37 ms (p99 58 ms) |
| RPC V754, 12 kết nối song song | 1,3 ms (7.637 lần / giây) | | 83 ms (143 lần / giây) |
| Lõi: dựng danh sách 10.000 + 10.000 mục / so một người | | | 2,2 ms / 0,54 µs |

- `blocked_phone_match` tăng tuyến tính theo số người bị chặn (~4,4 µs mỗi người, chủ yếu chuẩn hoá SĐT từng dòng). Ở mức hôm nay
  (58 người) dưới 1 ms; tới khoảng 1.000 người mới thêm ~5 ms mỗi data, vẫn xa trần 3 giây của Desktop. Chưa tối ưu.
- RPC trả tối đa 5.000 Zalo ID và 5.000 Global ID (đủ gấp ~86 lần mức chặn nhiều nhất hôm nay); quá mức đó người phía sau không được
  tầng 2 kiểm (tầng 1 vẫn kiểm).
- Đọc danh sách tối đa 15 giây và một phần ba thời gian còn lại của bước; quá thì gửi như thường (bài kiểm "đọc treo").

Kiểm thêm: bộ kiểm engine Desktop (`campaign-outcome-engine-check-all.cjs`, mọi nhóm đạt), bộ kịch bản sự cố engine (`engine-v2-scenarios/run.cjs`).
WebApp toàn bộ test Web: hỏng 5 bài `CampaignDetailDock.test.tsx` (hỏng y hệt trên `dev_1` gốc); `CampaignsPage` / `DataGroupsPage`
chỉ hỏng khi máy tải nặng lúc chạy cả bộ, chạy riêng đạt.
