# Không gửi tin đến Zalo đã bị tài khoản chặn — phương án

Tình trạng 07/12/2026: **anh chốt mục 9 rồi bảo "Thực thi"; đã code xong ở akaAgent và akaAgentWebApp (nhánh
`claude/quirky-johnson-vrdx7q`), đã merge (akaAgent #939, WebApp #389), V729 đã apply akachat 17:41–17:45 VN 07/12; chưa
deploy / build / phát hành; chi tiết ở mục 10.** Số đo ở
mục 2 đọc chỉ đọc trên akachat trưa 07/12. Ba việc thử trên Zalo thật ở mục 6 vẫn chưa làm.

## 1. Yêu cầu

Chiến dịch gửi tin nhắn Zalo tới người dùng Zalo (bạn bè / người lạ, data là Zalo ID):

- Thẻ "Loại trừ gửi cho khách hàng" có thêm ô chọn **"Không gửi tin đến Zalo đã bị tài khoản chặn"**, tích sẵn.
- Ô đang tích thì lúc lưu chiến dịch, hệ thống tự bỏ khỏi danh sách những người mà tài khoản gửi đã chặn trên Zalo,
  so theo Zalo ID hoặc Global ID.
- Cách chạy chiến dịch giữ nguyên.

## 2. Hiện trạng

### 2.1 App đã có sẵn dữ liệu "đã chặn", nhưng chưa nơi nào dùng

Zalo trả cờ `isBlocked` trong danh sách bạn bè (`getAllFriends`) và trong hồ sơ một người (`getUserInfo`). App đang lưu
cờ này ở hai nơi:

| Nơi lưu | Ai ghi | Số đo 07/12 |
|---|---|---|
| `zalo_users.is_blocked` (theo từng tài khoản akaAgent) | Desktop / App Server khi quét bạn bè, lấy bạn bè đầu lượt, đọc hồ sơ lúc gửi ([accountContactRepository.ts](../src/main/data/repositories/accountContactRepository.ts)); API Web khi quét data | 7,17 triệu dòng; 81% chưa biết (trống), 18,9% không chặn, khoảng 0,01% đang chặn (ước 700 dòng theo thống kê của Postgres; chưa đếm chính xác vì bảng 7,9 GB không có chỉ mục theo cột này) |
| `chat_zalo_account_user.is_blocked` (theo từng nick Zalo, chỉ tổ chức có akaChat) | ChatApi, mỗi lần nick nối lại | 423 người đang bị chặn ở 128 nick; 419 người có Global ID; nick chặn nhiều nhất 28 người |

Trong 423 người bị chặn ở bảng Chat: 235 là bạn bè, 188 (44%) không phải bạn bè (chưa rõ quan hệ 148, đã huỷ kết bạn 21,
đang có lời mời 12, người lạ 7). Tức là người bị chặn không chỉ nằm trong danh sách bạn bè.

Chưa nơi nào đọc cờ này: form không hiện, bước lấy danh sách bạn bè đầu lượt không lọc
([materialize.ts](../packages/campaign-engine/src/zalo/materialize.ts)), bộ chạy không xét.

### 2.2 Zalo không có sẵn lệnh "lấy danh sách chặn" trong thư viện đang dùng

zca-js (bản 2.1.2 đang dùng và bản mới nhất 2.4.0) chỉ có lệnh chặn / bỏ chặn (`blockUser`, `unblockUser`), không có
lệnh đọc danh sách chặn. Vì vậy app chỉ biết một người bị chặn khi đã đọc danh sách bạn bè hoặc hồ sơ của người đó.
Người lạ bị chặn mà app chưa từng đọc hồ sơ thì app không biết.

### 2.3 Người đã chặn có đang nằm trong data chiến dịch không

Lấy 478 cặp (tài khoản akaAgent, người bị chặn) từ bảng Chat rồi tìm trong data chiến dịch của đúng tài khoản đó:
30 cặp có mặt, 55 dòng data (48 dòng tạo trong 60 ngày, 6 dòng đang chờ gửi).

| Loại chiến dịch | Dòng data trùng người đã chặn |
|---|---|
| Nhắn tin theo SĐT | 39 |
| Nhắn tin bạn bè | 8 |
| Nhắn tin thành viên nhóm | 4 |
| Huỷ lời mời kết bạn | 4 |

Phần lớn các dòng này có kết quả "thành công". DB không ghi thời điểm chặn nên **chưa biết** tin được gửi trước hay sau
khi chặn, và chưa biết Zalo trả gì khi gửi cho người đang bị chặn (việc thử số 2 ở mục 6).

### 2.4 Danh sách người nhận có sẵn lúc lưu hay tới lúc chạy mới có

Chiến dịch nhắn tin Zalo tạo trong 30 ngày (chưa xoá):

| Loại | Số chiến dịch | Danh sách người nhận |
|---|---|---|
| Nhắn tin theo SĐT | 7.923 | SĐT, lúc lưu chưa có Zalo ID |
| Nhắn tin thành viên nhóm | 783 | Zalo ID, có lúc lưu (45 chạy bằng Nhóm data) |
| Nhắn tin bạn bè | 394 | chọn tay khoảng 67; **toàn bộ bạn bè 44 và theo tag 283: tới đầu lượt chạy mới lấy danh sách** |
| Khách hàng cũ | 10 | Zalo ID, có lúc lưu |
| Đề xuất kết bạn, sinh nhật, group thời gian thực | 16 | tới lúc chạy mới có |

Hai điều rút ra:

- "Lọc lúc lưu" chỉ làm được với danh sách có sẵn lúc lưu: thành viên nhóm, khách hàng cũ, bạn bè chọn tay
  (khoảng 810 chiến dịch / 30 ngày).
- 327 / 394 chiến dịch nhắn tin bạn bè (83%) không có danh sách lúc lưu. Nếu chỉ lọc lúc lưu thì ô chọn không có tác dụng
  với các chiến dịch này (câu 1 ở mục 9).

### 2.5 Mẫu có sẵn để làm theo

Luật "chặn danh sách quét bằng tài khoản khác" ([V679](ZALO_UID_ACCOUNT_GUARD_PLAN.md)) đã làm đúng kiểu này: một hàm DB
kiểm danh sách Zalo ID theo tài khoản lúc lưu, API Web và Desktop cùng gọi, kiểm ở tạo / sửa / Thêm data. Phương án này
dùng lại cách đó.

## 3. Thiết kế đề xuất

### 3.1 Ô chọn

- Vị trí: ngay dưới dòng "Khách hàng đã từ chối nhận tin luôn được loại trừ" của thẻ loại trừ, ở cả thẻ cũ
  (`CampaignSendExclusions`) lẫn thẻ mới "Không gửi cho" (`CampaignSendExclusionsCard`), trên Desktop (form thường và
  form Agent), Web và iOS.
- Chỉ hiện ở loại chiến dịch lọc được: Nhắn tin bạn bè, Nhắn tin thành viên nhóm, Khách hàng cũ. Không hiện ở Nhắn tin
  theo SĐT và các loại tới lúc chạy mới có danh sách, để khách không tưởng là đã lọc.
- Lưu ở `extra_settings.zaloSkipBlockedByAccount` (đúng / sai), một giá trị cho cả chiến dịch. Chưa có khoá thì form coi
  là đang tích. Khoá nằm ngoài `zaloSendExclusionsByAccountId` nên không đụng trigger kiểm cấu hình loại trừ và bộ chạy
  không đọc nó.
- Dưới ô có một dòng báo trước, ví dụ: "Tài khoản zl QN đang chặn 12 người. 3 người trong danh sách sẽ không được đưa vào
  chiến dịch." kèm nút xem tên 3 người đó.

### 3.2 Ai là "đã bị tài khoản chặn" (luật viết một chỗ trong DB)

Người bị chặn của một tài khoản gửi = các dòng `zalo_users` có `is_blocked = 1` của tài khoản đó và của các tài khoản
cùng nick Zalo (một Zalo có thể được thêm vào akaAgent hai lần, ví dụ bản QR và bản Server; dùng hàm có sẵn
`private.aka_agent_zalo_same_nick_accounts`), cộng các dòng `chat_zalo_account_user.is_blocked` của nick đó nếu tổ chức
có akaChat.

Một dòng data bị coi là trùng khi:

- Zalo ID của dòng (đã chuẩn hoá như V679) bằng Zalo ID của một người bị chặn, hoặc
- Global ID của dòng bằng Global ID của một người bị chặn. Global ID của dòng lấy từ `zalo_users` theo Zalo ID, chỉ dùng
  dòng có Global ID tin được (`private.aka_agent_zalo_user_gid_trusted`, V668).

Chiến dịch có nhiều Zalo gửi (chính và phụ): người bị bất kỳ Zalo gửi nào của chiến dịch chặn thì bỏ.

### 3.3 Lọc ở những lúc nào

| Lúc | Việc làm |
|---|---|
| Tạo chiến dịch (kể cả tạo cho nhiều tài khoản, nhân bản) | Người bị chặn không được đưa vào chiến dịch |
| Thêm data | Như trên, khi chiến dịch đang tích ô |
| Sửa chiến dịch rồi lưu | Dòng mới: như trên. Dòng đang "chờ xử lý" mà trùng: chuyển "tạm dừng" kèm ghi chú (câu 3 ở mục 9) |

Không lọc: lúc chạy (nhận data, gửi), bấm Tiếp tục, data vào chiến dịch bằng đường khác (Nhóm data, tự thêm theo tag,
Tự động hóa). Dòng đã gửi hoặc đang chạy không bị đụng tới.

### 3.4 Không kiểm được thì sao

Hàm DB lỗi, hết giờ, hoặc DB chưa có hàm: lưu như cũ, không lọc, không chặn việc lưu (như V679). Có công tắc khẩn
`campaign.skip_blocked_by_account` (`on` / `off`, thiếu dòng = `on`) để tắt cả tính năng mà không cần phát hành app.

### 3.5 Bản app cũ

- Desktop cũ, iOS cũ không có ô chọn và không gửi khoá mới: API và Desktop chỉ lọc khi lần lưu có gửi khoá với giá trị
  đúng, nên bản cũ lưu y như hiện nay.
- Bản cũ sửa chiến dịch sẽ làm mất khoá (form dựng lại `extra_settings`); lần sau mở bằng bản mới thì ô lại tích sẵn.
  Không ảnh hưởng lúc chạy vì bộ chạy không đọc khoá này.

### 3.6 Giới hạn phải nói rõ với khách

- App chỉ biết người bị chặn sau khi đã đọc danh sách bạn bè hoặc hồ sơ của người đó. Người lạ bị chặn mà app chưa từng
  đọc hồ sơ thì không lọc được, trừ khi tìm ra lệnh đọc danh sách chặn của Zalo (việc thử số 3).
- Khách bỏ chặn trên Zalo thì app vẫn coi là đang chặn cho tới lần đọc lại danh sách bạn bè. Dòng báo trước có nút xem
  tên và nút "Cập nhật" (quét lại bạn bè) để khách tự kiểm; không đồng ý thì bỏ tích.

## 4. Phần việc

### 4.1 DB (một migration, số chọn lúc viết, kiểm sổ ngay trước khi apply)

- Chỉ mục nhỏ `zalo_users (account_id) WHERE is_blocked = 1` (khoảng 700 dòng) để lấy nhanh danh sách chặn của một tài
  khoản. Dựng `CONCURRENTLY` ngoài giờ làm việc vì phải đọc cả bảng 7,9 GB một lần (cách chạy lệnh dài như V714 p1).
- Hai hàm cùng một lõi, theo mẫu V679: `aka_agent_campaign_blocked_check_v1(payload)` cho Desktop (nhân viên lấy từ
  phiên) và `aka_agent_control_campaign_blocked_check(staff, org, payload)` cho API Web (`service_role`). Ba chế độ:
  - `uids`: tài khoản (tối đa 50) + Zalo ID (tối đa 2.000 mỗi lượt): trả Zalo ID bị chặn theo từng tài khoản, tên để hiện,
    tổng số người tài khoản đang chặn, lần đọc bạn bè gần nhất.
  - `campaign`: đếm dòng đang chờ của một chiến dịch mà trùng (để báo trước ở form sửa).
  - `apply`: chuyển các dòng đang chờ mà trùng sang "tạm dừng" kèm ghi chú; từ chối khi chiến dịch đang chạy.
- Dòng thiết lập `campaign.skip_blocked_by_account`.
- Không sửa hàm nhận lượt, hàm báo kết quả, trigger hay bảng nào của bộ chạy.

### 4.2 akaAgentWebApp (API + Web + iOS)

- `packages/control-api/src/campaignBlockedTargets.ts`: hợp đồng dùng chung (loại chiến dịch áp dụng, chia lượt, đọc kết
  quả, câu cho khách); Desktop chép nguyên văn sang `src/shared`.
- API: `POST /campaigns/blocked-check` cho form báo trước; `aka-agent-control.service.ts` lọc ở đúng bốn chỗ đang gọi
  kiểm UID của V679 (tạo, tạo nhiều tài khoản, sửa, Thêm data) rồi trả số người đã bỏ.
- Web: ô chọn + dòng báo trước ở `CampaignSendExclusions.tsx` và `CampaignSendExclusionsCard.tsx`; thêm khoá vào
  `campaign-core` (`submission.ts`); cửa sổ Thêm data có dòng "Đã bỏ N người tài khoản đã chặn".
- iOS: ô chọn ở `apps/mobile/src/features/campaign/SendExclusions.tsx`; phần lọc do API làm.

### 4.3 akaAgent (Desktop)

- `src/shared/campaignBlockedTargets.ts` (bản chép), `src/main/services/campaignBlockedTargetsService.ts`, kênh IPC
  `campaign:blocked-check`.
- Ô chọn + dòng báo trước ở `CampaignSendExclusions.tsx`, `CampaignAgentSendExclusions.tsx`,
  `CampaignSendExclusionsCard.tsx`; hai form (`CampaignFormModal`, `CampaignAgentFormModal`) bỏ người bị chặn trước khi tạo.
- Tiến trình chính kiểm lại ở `DB_ADD_CAMPAIGN_INPUT_DATA_ROWS` và gọi `apply` sau `DB_UPDATE_CAMPAIGN`
  ([campaignHandlers.ts](../src/main/ipc/handlers/campaignHandlers.ts)), đặt ở handler như V679, không đặt trong
  repository vì bộ lập lịch gọi thẳng repository.
- Không sửa `campaignScheduler.ts`, lõi engine, App Server.

## 5. Chưa phủ ở đợt này

| Trường hợp | Vì sao | Hướng |
|---|---|---|
| Sinh nhật | Danh sách lấy ở đầu lượt chạy; anh chỉ chốt bạn bè "toàn bộ" / "theo tag" | Đợt sau, cùng cách ở mục 10 |
| Nhắn tin theo SĐT | Lúc lưu chưa có Zalo ID; anh chốt 07/12 "tạm thời chưa áp dụng" | Đợt sau |
| Data vào sau bằng Nhóm data, tự thêm theo tag, Tự động hóa | Không qua bước lưu của form | Đợt sau, dùng lại hàm ở 4.1 |
| Người lạ bị chặn mà app chưa từng đọc hồ sơ | App không biết | Việc thử số 3 |

## 6. Việc phải thử trên Zalo thật trước khi code

Cần tài khoản Zalo thử của anh; phiên cloud không làm được.

1. Chặn một người trên điện thoại rồi đọc lại danh sách bạn bè và hồ sơ: `isBlocked` có thành 1 không; bỏ chặn có về 0
   không. Việc này xác nhận cờ đúng nghĩa "tài khoản chặn người đó". Em tin là đúng nhưng chưa có bằng chứng trực tiếp.
2. Gửi tin cho người đang bị chặn: Zalo trả mã gì, tin có tới không. Biết để ước tác dụng và viết ghi chú cho đúng.
3. Zalo Web (Cài đặt, Quyền riêng tư, danh sách chặn) gọi địa chỉ nào để lấy danh sách chặn. Có thì thêm một lệnh đọc
   danh sách chặn khi quét bạn bè, phủ được cả người lạ.

Kết quả việc 1 sai thì phương án này phải làm lại phần nguồn dữ liệu.

## 7. Kiểm thử

- DB: bài kiểm trên Postgres cục bộ theo mẫu `scripts/zalo-uid-account-guard/`: đúng nhân viên / tổ chức, tài khoản cùng
  nick, trùng theo Zalo ID, trùng theo Global ID, Global ID không tin được thì không dùng, chiến dịch đang chạy thì
  `apply` từ chối, giới hạn 2.000 Zalo ID, công tắc tắt.
- Chạy thử hàm trên production trong giao dịch tự huỷ với danh sách thật của vài chiến dịch, đo thời gian lần đầu
  (dữ liệu chưa vào bộ nhớ đệm) và các lần sau; xem kế hoạch truy vấn có đi đúng chỉ mục.
- So trên dữ liệu thật: mọi người bị bỏ đều có dòng chặn trong DB; không ai bị bỏ ở chiến dịch không tích ô.
- Desktop: bài kiểm service + bài kiểm giao diện hai form (tích, bỏ tích, dòng báo trước, tạo, sửa, Thêm data, DB lỗi thì
  vẫn lưu). Web: e2e form. So md5 bản hợp đồng dùng chung giữa hai repo.
- Bài kiểm lùi: bộ kiểm V679 và loại trừ gửi (V657, V666) vẫn đạt; bộ chạy không đổi nên không cần chạy lại bộ kịch bản
  engine, trừ khi anh chọn làm câu 1 ở lõi.

## 8. Thứ tự đưa lên

1. Thử ba việc ở mục 6.
2. Chỉ mục (ngoài giờ), rồi migration hàm + công tắc (ngoài giờ, vì tạo hàm làm PostgREST nạp lại schema).
3. Deploy API rồi Web: khách Web dùng được ngay.
4. Build Desktop; phát hành iOS.

Gỡ: đặt công tắc `off` (có hiệu lực ngay); gỡ hẳn thì bỏ hai hàm và chỉ mục, không có dữ liệu nào phải trả lại ngoài các
dòng đã "tạm dừng" (khách tự mở lại được).

## 9. Câu chờ anh chốt

1. **Nhắn tin bạn bè "toàn bộ" / "theo tag" (83% chiến dịch bạn bè).** Em đề xuất lọc luôn ở bước lấy danh sách bạn bè
   đầu lượt: Zalo trả sẵn cờ chặn của từng bạn bè ngay trong lần đọc đó, không thêm lệnh gọi nào, bước gửi không đổi.
   Không làm thì ô chọn chỉ hiện khi chiến dịch bạn bè ở chế độ chọn tay. Làm ở lõi engine (cần build Desktop / App
   Server và deploy worker Fly) hay ở hàm DB thêm data, em chốt khi đọc xong cổng Fly.
2. **Nhắn tin theo SĐT (87% chiến dịch nhắn tin, 39 / 55 dòng trùng ở mục 2.3).** Ngoài phạm vi theo lời anh. Có muốn
   làm ở đợt sau không: lúc lưu, bỏ SĐT mà app đã biết là của người bị chặn.
3. **Dòng đang chờ của chiến dịch đã có, lúc sửa rồi lưu.** Em đề xuất chuyển "tạm dừng" kèm ghi chú, để khách thấy lý do
   và mở lại được sau khi bỏ chặn. Lựa chọn khác: xoá khỏi danh sách.
4. **Chiến dịch cũ mở ra sửa.** Em đề xuất ô tích sẵn như chiến dịch mới, tức lần lưu đó sẽ lọc. Lựa chọn khác: chiến
   dịch cũ để trống, khách tự tích.
5. **Hai nguồn lệch nhau** (bảng Chat nói đã bỏ chặn, `zalo_users` còn ghi chặn, hoặc ngược lại). Em đề xuất đợt 1 coi là
   đang chặn khi một trong hai nguồn nói chặn, vì gửi nhầm cho người đã chặn tệ hơn bỏ sót một người.
6. **Câu cho khách** (chưa duyệt):
   - Ô chọn: "Không gửi tin đến Zalo đã bị tài khoản chặn"
   - Dòng báo trước: "Tài khoản {tên} đang chặn {N} người. {M} người trong danh sách sẽ không được đưa vào chiến dịch."
   - Chưa có dữ liệu: "Chưa đọc danh sách bạn bè của tài khoản {tên} nên chưa biết ai đang bị chặn."
   - Sau khi lưu: "Đã bỏ {M} người tài khoản đã chặn."
   - Ghi chú của dòng "tạm dừng": "Không gửi vì tài khoản đã chặn người này."

Anh chốt 07/12: câu 1 đồng ý (lọc ở bước lấy danh sách bạn bè đầu lượt); câu 2 tạm thời chưa áp dụng; câu 3–6 theo đề
xuất.

## 10. Tình trạng code (07/12/2026)

Đã merge 07/12/2026 theo yêu cầu ("Mở PR và merge hai nhánh đi"): akaAgent `dev_3` qua
[#939](https://github.com/aligoinc/akaAgent/pull/939), WebApp `dev_1` qua
[aligoinc/akaAgentWebApp#389](https://github.com/aligoinc/akaAgentWebApp/pull/389). **V729 đã apply akachat 07/12/2026 theo yêu
cầu ("Áp đi"), không apply lại**: chỉ mục 17:41–17:43 VN qua job pg_cron như V714 p1 (48 kB, 622 người bị chặn trên 219 tài
khoản), hàm 17:45:24 VN (sổ `20261207104524`, md5 sổ = file); gọi thử chỉ đọc trên dữ liệu thật đạt, 0 lỗi 5xx lúc apply
([biên nhận](../migrations/snapshots/zalo-blocked-by-account-v729/apply-receipt.json)). Đưa lên tối 07/12: Desktop + App Server 11.4.0 có #939 (Desktop phát hành 20:32 VN,
VPS khởi động lại 20:32–20:35 VN, chưa xem `version.txt`); ChatApi `api` / `zalo_runtime` / `worker` chạy nguyên `dev` `a342528`
(có lõi lọc của aligoinc/akaAgentChatApi#247) từ 20:38–20:42 VN (biên nhận ChatApi #250); API Web gọi
`aka_agent_control_campaign_blocked_check` từ 22:17 VN (`edge_logs`, máy API Web); iOS 1.4.0 (29) có phần này, gửi Apple duyệt
21:13 VN. Bài kiểm đường Fly: aligoinc/akaAgentChatApi#251 (merge `dev` 07/12, `8614467e`). Kiểm thử lặp ở mục 11.

| Phần | Ở đâu | Kiểm |
|---|---|---|
| DB V729 (hàm `uids` / `campaign` / `apply`, công tắc `campaign.skip_blocked_by_account`) | akaAgent [migration](../migrations/migration_v729_zalo_blocked_by_account.sql), [chỉ mục](../migrations/migration_v729_zalo_blocked_by_account_index.sql), [gỡ](../migrations/rollback_v729_zalo_blocked_by_account.sql) | `PG_MODULE_DIR=<có node_modules/pg> LC_ALL=C node scripts/zalo-blocked-by-account/v729-smoke.cjs` (40) |
| Hợp đồng dùng chung (câu cho khách, khoá `zaloSkipBlockedByAccount`, luật lọc) | WebApp `packages/control-api/src/campaignBlockedTargets.ts`, chép nguyên văn sang akaAgent `src/shared/campaignBlockedTargets.ts` (sửa ở WebApp trước) | WebApp `campaignBlockedTargets.test.ts`; Desktop smoke so md5 |
| API Web: lọc lúc tạo / sửa / Thêm data, `POST /campaigns/blocked-check` | WebApp `apps/api/src/modules/aka-agent-control/campaignBlockedTargets.ts` | `aka-agent-control.service.test.ts` |
| Web + iOS: ô trong thẻ Loại trừ gửi, báo trước, xem tên, Cập nhật, hỏi lại khi sửa | WebApp `apps/web/src/features/CampaignBlockedTargetsOption.tsx`, `apps/mobile/src/features/campaign/BlockedTargetsOption.tsx` | `CampaignBlockedTargetsOption.test.tsx` |
| Desktop: IPC `campaign:blocked-check`, lọc trước khi tạo, Thêm data và sau khi lưu bản sửa ở tiến trình chính, ô trong form thường + form Agent | akaAgent [service](../src/main/services/campaignBlockedTargetsService.ts), [ô](../src/renderer/src/components/CampaignPanels/CampaignBlockedTargetsOption.tsx) | `WEBAPP_REPO=… node scripts/zalo-blocked-by-account/desktop-smoke.cjs` (8), `node scripts/zalo-blocked-by-account/run-option-ui-smoke.cjs` (8) |
| Bạn bè "toàn bộ" / "theo tag": bỏ bạn bè có cờ `isBlocked` khi lấy danh sách đầu lượt, vẫn lưu danh bạ, in "ℹ️ Bỏ qua N bạn bè tài khoản đã chặn" | lõi engine [materialize.ts](../packages/campaign-engine/src/zalo/materialize.ts) + bộ chạy cũ `campaignScheduler.ts` | `node scripts/zalo-blocked-by-account/materialize-smoke.cjs` (4), V505 smoke 9/9 |

Không kiểm được (DB chưa có V729, lỗi, quá giờ, công tắc `off`): lưu như cũ, form không báo số. Bước lọc đầu lượt không
gọi DB nên công tắc `off` không tắt được nó; muốn tắt thì khách bỏ tích ô, hoặc sửa code.

Giới hạn đã biết:

- Fly (ChatApi worker) chạy lõi engine chép sang: lõi có ở ChatApi `dev` từ #247 (kiểm 07/12: `node scripts/sync-campaign-engine.cjs
  --to <ChatApi> --check` 69/69 file khớp `dev_3`), `worker` chạy bản đó từ 20:40 VN 07/12; 3 ca kiểm bộ chạy Fly thật ở
  aligoinc/akaAgentChatApi#251 (tắt bộ lọc trong lõi thì ca toàn bộ bạn bè và ca tag hỏng). Runtime Fly trả nguyên đối tượng `User` của zca-js cho lệnh `get_all_friends_page` (`getAllFriendsPage` của kết
  nối chiến dịch, `result` của `zalo.command.result` là `z.unknown()`), nên cờ `isBlocked` tới được lõi. Bộ chạy cũ của Fly
  (`apps/system-worker/src/campaignInputMaterializer.ts`) không lọc; 07/12 chỉ tổ chức 703, 1783 (có Chat, tắt cờ engine)
  dùng nó và không có chiến dịch bạn bè "toàn bộ" / "theo tag" nào.
- Data thêm bằng "Thêm từ nhóm" lúc tạo (danh sách chụp từ Nhóm data) không qua bước lọc.
- Data vào sau bằng Nhóm data, tự thêm theo tag, Tự động hóa: không lọc (mục 5).

Thứ tự đưa lên: ~~chỉ mục V729~~ → ~~migration V729~~ (cả hai xong 07/12) → deploy
~~API rồi Web~~ → ~~build Desktop / App Server~~ (11.4.0), phát hành iOS (1.4.0 chờ Apple duyệt) → ~~chép lõi sang ChatApi~~ (#247) →
~~deploy `worker`~~ (cả hai xong tối 07/12).

## 11. Kiểm thử lặp (07/12/2026)

Anh yêu cầu "Kiểm thử và cải tiến … ít nhất 3 vòng không còn vấn đề gì cả". Một vòng:

```
PG_MODULE_DIR=<có node_modules/pg> WEBAPP_REPO=../akaAgentWebApp LC_ALL=C \
  node scripts/zalo-blocked-by-account/fuzz-round.cjs --seed N --cases 1500 --scale --real <mẫu thật ngoài repo>
```

Cần locale `en_US.UTF-8` trên máy (`localedef -i en_US -f UTF-8 en_US.UTF-8`): production dùng locale này và `\s` của regex
trong hàm DB phụ thuộc nó. Mỗi vòng dựng PostgreSQL cục bộ với bảng + hàm thật của production (`fixture.sql`) rồi V729, thế giới
mới gồm mẫu thật lấy ngẫu nhiên (một nửa số chiến dịch của mẫu, 3% giá trị bị làm sai cố ý: UID có khoảng trắng Unicode / đuôi
`_0` / chữ hoa, cờ chặn đổi ngẫu nhiên) + dữ liệu tự sinh (tài khoản cùng nick, tài khoản Chat, nhân viên khoá / xoá, sai tổ chức,
`flatform_type` lạ, chiến dịch đúng 4.999 / 5.000 / 5.001 dòng chờ, UID rác), và so với mô hình viết độc lập
([fuzz/model.cjs](../scripts/zalo-blocked-by-account/fuzz/model.cjs)):

- hợp đồng dùng chung: md5 bản Desktop = WebApp, đọc kết quả sai khuôn, câu cho khách không có `NaN` / số âm;
- bước lọc đầu lượt (lõi engine và bộ chạy cũ) trên danh sách bạn bè có dòng trùng người;
- hàm bỏ khoảng trắng của JS so với hàm DB trên mọi ký tự khoảng trắng Unicode;
- ba chế độ `uids` / `campaign` / `apply` của V729 với 17 giá trị công tắc, phiên Desktop thật (`aka_agent_desktop`), hai lượt `apply`
  đồng thời, dịch vụ API Web và Desktop thật với RPC lỗi / trả rác, mọi chiến dịch một lượt, tốc độ (50 tài khoản × 2.000 UID;
  `--scale`: 5 tài khoản 200.000 bạn bè);
- ô báo trước khi chia data cho nhiều tài khoản: số dòng ô báo ở từng tài khoản = số dòng thật sự bị bỏ lúc lưu (Web / iOS đi qua
  `createCampaign` thật của control-client).

Mẫu thật lấy chỉ đọc từ production, tên đã che, để ngoài repo: lần 1 (257 chiến dịch, 53.098 dòng data), lần 2 trước vòng 5
(209 chiến dịch chia đều theo loại có ô chọn, 68.898 dòng data, 44.610 hồ sơ Zalo).

| Vòng | Kết quả | Sửa |
|---|---|---|
| 1 | 4 lỗi | (1) hàm bỏ khoảng trắng của JS thiếu U+001C–U+001F, U+0085 mà hàm DB trên production bỏ (máy thử locale khác production nên `fixture.sql` thêm thẳng các ký tự này); (2) bạn bè có hai dòng cùng người, một dòng chặn một dòng không: lõi engine và bộ chạy cũ chỉ xét dòng đầu nên có khi vẫn gửi; nay một dòng chặn là bỏ người đó; (3) câu cho khách có thể in "NaN" / số âm khi số đầu vào hỏng; (4) công tắc khẩn chỉ nhận chữ `off` (thêm `false`, `"off"`, `{"mode":"off"}`, `{"audience":"off"}`, `{"enabled":false}`, có khoảng trắng / chữ hoa) |
| 2 | sạch | |
| (rà sau vòng 2) | 1 lỗi | khi chia data cho nhiều tài khoản, ô báo trước chia trên danh sách thô còn lúc lưu bỏ dòng không hợp lệ và dòng trùng rồi mới chia (dòng i về tài khoản i % n), nên số báo ở từng tài khoản lệch số thật sự bị bỏ (cách cũ lệch ở 36–38% lượt kiểm); sửa Web `CampaignFormPage`, iOS `campaigns/new.tsx`, Desktop hai form: ô dùng đúng danh sách sẽ lưu |
| 3, 4 | sạch | |
| 5 (mẫu thật mới) | sạch | |
| 6 (mẫu mới, 3.000 ca) | sạch | |

Vòng 3–6 sạch liền sau lần sửa cuối, ~56.700 lượt kiểm. Bài kiểm cũ chạy lại đạt: `v729-smoke` 40, `desktop-smoke` 8,
`materialize-smoke` 4, `run-option-ui-smoke` 8, V679 `desktop-guard-smoke` 11 và `fuzz-round` seed 11–12 (cùng hàm bỏ khoảng
trắng); WebApp control-api 1.118, campaign-core 630, control-client 84, API 3.137, Web, iOS 1.436 bài.
