# V796: hộp thư Page, nhận đúng khách khi Page có nhiều người trùng tên

15/12/2026. Anh hỏi "có phương án nào khi gặp người cùng tên … vẫn xác định và gửi không", xem kết quả thử trên Page Flyby rồi chốt
"cứ code đi, không có ảnh hưởng lớn thì cứ làm đi, lỗi thì cũng về như hiện tại".
**Migration đã apply akachat 16:53:38 VN 15/12/2026** theo yêu cầu ("ok apply rồi thử đi"; sổ `20261215095337`, md5 sổ = tệp `046dd9b5…`, không apply lại;
[biên nhận](../migrations/snapshots/engine-facebook-v796/apply-receipt.json)); đã chạy thử trọn đường trong app dev trên Page Flyby (mục dưới).
**Merge `dev_3` qua [PR #1027](https://github.com/aligoinc/akaAgent/pull/1027) 15/12/2026 theo yêu cầu, có từ Desktop 12.1.0** (phát hành tối 15/12). Từ 16/12 cách tìm mã
đổi (mục "Tìm mã theo mọi tài khoản trên máy" dưới), cần bản Desktop sau 12.1.0. Hai phần:

- Migration chỉ dữ liệu: đổi code khối 2885 `[engine] fb_send_page_inbox_message` và md5 đã duyệt của bước 20. Không đổi mã lỗi, câu cho khách hay
  chính sách. [migration_v796_facebook_page_inbox_same_name.sql](../migrations/migration_v796_facebook_page_inbox_same_name.sql), bản gỡ
  `rollback_v796_…`, sinh bằng `node scripts/build-v796-sql.cjs` (`--check` so với tệp), **dựng trên V797** (bản đang chạy: V797 apply 16:22 VN
  15/12 trên V795; V796 viết trước nhưng V797 lên trước nên em dựng lại V796 trên V797, giữ số).
  md5 khối 2885 / bước 20: `e8614bb1…` (V797) → `f30be95b7623693a23012d2d4c56af81`. Khối bộ cũ 2679 không đổi.
  Sửa khối này về sau thì dựng từ `require('./build-v796-sql.cjs').NEW_CODE`.
- Desktop: bộ lập lịch đưa biến `inputDataConversationId` vào lượt gửi hộp thư Page
  ([campaignScheduler.ts](../src/main/services/campaignScheduler.ts) `readPageInboxConversation`,
  [localAccountContactRepository.ts](../src/main/data/repositories/localAccountContactRepository.ts) `findPageInboxConversation`).

Hai phần độc lập về thứ tự: khối mới gặp lượt không có biến thì chạy y như V797; app mới gặp khối cũ thì biến không ai đọc.
Chỉ khi có cả hai (V796 đã apply và máy chạy bản Desktop có biến) thì phần nhận đúng người mới hoạt động.

## Vấn đề

Khách inbox Page trong data chiến dịch chỉ có tên, mã khách (PSID) và SĐT. Trang hộp thư Business Suite chỉ tìm theo tên và chỉ dùng mã người
(UID Facebook); PSID không có ở đâu trên trang. Page có hai người trùng nguyên tên thì tới V797 (bản đang chạy):

1. **Ở danh sách kết quả tìm kiếm, khối bấm người đầu tiên đúng tên**, không biết đó có phải khách trong data không. Hai khách trùng tên trong
   cùng chiến dịch thì người đứng đầu nhận hai tin, người kia không nhận tin nào, và lịch sử vẫn ghi "thành công" cho cả hai. Lượt tìm bằng tên
   rút gọn (V772), và lượt tìm lại sau khi tải lại hộp thư (V797), thì không chọn ai và báo FB23.
2. Ở danh sách cuộc trò chuyện có từ 2 dòng Messenger đúng tên thì báo FB61, không gửi. Sau V795 (bỏ dòng bình luận) ca này hiếm: từ lúc apply
   V795 tới 16:30 VN 15/12 có 275 lượt, 0 lượt FB61.

Quy mô (chỉ đọc, 15/12): 31 chiến dịch hộp thư Page chạy từ 13/12 có 68.064 khách, trong đó **9.003 khách (13%) trùng nguyên tên với khách khác
trong cùng chiến dịch** (3.534 nhóm tên, nhóm lớn nhất 18 người; đã bỏ tên chung kiểu "Người dùng Facebook"). Chưa biết bao nhiêu trong số đó
Facebook thật sự hiện cùng lúc ở kết quả tìm kiếm; V796 ghi số này cho mọi lượt (xem Theo dõi).

Thử trên Page Flyby thật 15/12: một cặp khách trùng tên, khách có số `…4320` đứng **thứ hai** trong kết quả tìm kiếm, nên bản đang chạy gửi cho khách
này sẽ bấm nhầm sang người kia.

## Cầu nối giữa data của app và trang

- Lúc quét khách inbox Page (Graph API), app lưu ở kho trên máy (SQLite `auto_account_contacts`, `contact_type = page_inbox_customer`) cả PSID
  lẫn mã cuộc trò chuyện `extra_data.conversationId` dạng `t_<15–18 chữ số>`.
- Mã trang của hộp thư mở theo một người (`…/latest/inbox/all?asset_id=<page>&selected_item_id=<UID>&thread_type=FB_MESSAGE`) có sẵn bản ghi
  cuộc trò chuyện của người đó trong thẻ `script[type="application/json"]`: lời gọi `deleteThenInsertThread` 90 tham số, tham số 7 là UID, tham
  số 63 là đúng số trong `t_…`. Tải mã trang bằng `fetch` ngay trong trang (khoảng 1,5 giây, 1,6 MB) là đọc được, không cần mở cuộc trò chuyện.
- Mã người đọc được mà không bấm, từ dữ liệu trang gắn vào phần tử (React): khung kết quả tìm kiếm `._7znk` có `entry.messengerThreadID`, dòng
  đã lọc có `customerComm.target_id`, dòng danh sách đầy đủ có sẵn `data-maiba-contact-id`.
- Đã thử không được: mở trang bằng PSID, bằng số `t_`, hay đường dẫn cũ `facebook.com/<page>/inbox/<số>`.

## Bản sửa

Chỉ chạy khi **có từ 2 người / 2 dòng đúng tên VÀ lượt có số của khách** (`inputDataConversationId`, 10–20 chữ số, nhận cả dạng `t_…`):

1. Đọc mã người của từng ứng viên (2–6 người; phải đọc đủ và khác nhau).
2. Với từng người, lấy bản ghi cuộc trò chuyện: đã đọc trong phiên trang này thì dùng lại, có sẵn trong mã trang đang mở thì đọc luôn, không thì
   tải mã trang theo người đó (hạn 15 giây mỗi người, 30 giây cả bước). Bản ghi là của người đó khi chứa đúng mã người; khớp khi cùng bản ghi
   chứa đúng số của khách (so bằng nguyên giá trị, không phụ thuộc vị trí tham số).
3. Có người khớp: bấm đúng người đó ở kết quả tìm kiếm (kể cả lượt tên rút gọn và lượt tìm lại sau khi V797 tải lại hộp thư), hoặc bấm đúng
   dòng của người đó ở danh sách cuộc trò chuyện.
   Từ đó khối chỉ gõ khi **địa chỉ trang đang chọn đúng mã người này**, thêm vào bước so tên khung chat có sẵn (cả lúc xác minh lẫn ngay trước
   khi gõ, đính ảnh, gửi). Khung chat đúng tên mà là người khác thì dừng như FB24, không gõ.
4. Mọi trường hợp còn lại chạy y như V797: lượt không có số (bản app cũ, máy chạy không phải máy đã quét, khách không còn trong kho), không đọc
   được mã người, hai người ra cùng một mã, tải lỗi, mã trang không có bản ghi, không ai khớp, quá 6 người.

Bước mới chỉ đọc trang: không mở cuộc trò chuyện, không bấm, không gõ. Không thêm dòng tiến trình, không thêm mã lỗi. Kết quả bước có thêm
`sameName` (theo từng chỗ: `search`, `retry`, `reload`, `rows`) gồm số người (`people`), số người đã xem (`checked`), số người không lấy được bản ghi
(`unread`), có khớp không (`matched`), lý do bỏ qua (`skip`), thời gian (`ms`); không có tên hay mã.

Desktop: bản 12.1.0 chỉ tra đúng tài khoản của chiến dịch; kho không mở được, không có khách hoặc giá trị sai dạng thì không có biến. Loại chiến
dịch khác không đọc kho.

## Tìm mã theo mọi tài khoản trên máy (16/12/2026, anh: "ok sửa đi")

Merge `dev_3` qua [PR #1031](https://github.com/aligoinc/akaAgent/pull/1031) 16/12/2026 theo yêu cầu, chưa build Desktop.

Kiểm sau khi khách lên 12.1.0: nhân viên duy nhất chạy loại này bằng bản mới lúc đó có 1.280 lượt mà **0 lượt có mã**, cả 22 lượt trùng tên đều
`skip: no_thread`. Khách quét danh sách bằng vài tài khoản rồi nhân bản chiến dịch sang tài khoản khác (18 tài khoản, cùng tổ chức): khoảng 91%
người nhận xuất hiện lần đầu ở tài khoản khác với tài khoản đang chạy, mà kho lại tra đúng tài khoản đang chạy. Khoảng 9% còn lại đúng tài khoản
mà vẫn không có mã, chưa biết vì sao vì hàm cũ nuốt mọi lý do.

Mã khách (PSID) và mã cuộc trò chuyện là của Page, không phải của tài khoản quét: kho máy thử có 2.012 cặp (Page, khách), 153 khách quét bằng từ hai
tài khoản đều ra cùng một mã, 0 cặp lệch. `findPageInboxConversation(accountId, pageUid, PSID)` vì vậy:

1. Có bản ghi đúng mã của chính tài khoản đang chạy thì dùng, như trước.
2. Không có thì xem mọi tài khoản **cùng tổ chức** đã quét khách này của cùng Page trên máy; tất cả ra một mã thì dùng mã đó.
3. Các tài khoản ra mã khác nhau thì coi như không có mã, lượt chạy như cũ (xét ô "Vẫn gửi khi Page có nhiều người trùng tên").

Không thêm chỉ mục hay đổi kho của khách: đi từng tài khoản qua chỉ mục duy nhất có sẵn, khoảng 1 ms mỗi data ở kho 30.000 khách.

Lượt hộp thư Page nào cũng có thêm biến `inputDataConversationLookup` (lưu ở `auto_runs.variables`, khối không đọc, khách không thấy): `account` /
`machine` là nơi lấy được mã; `conflict`, `bad_thread`, `other_page`, `no_customer`, `empty_store`, `no_input`, `read_error[:<mã lỗi>]` là lý do không
có. Không ghi câu lỗi vì câu có đường dẫn trên máy khách. Theo dõi sau khi phát hành:
`scripts/engine-v2-facebook/page-inbox-conversation-lookup-report.sql` (chỉ đọc, 2 giờ gần nhất).

Không migration, không đổi khối, câu cho khách hay mã lỗi. Khách không phải quét lại; vẫn phải là máy đã quét danh sách.

## Chỗ khác với bản đang chạy ngoài ý "lỗi thì như hiện tại"

Khi đã biết chắc khách là ai mà trang lại mở người trùng tên khác (bấm xong danh sách đổi, dữ liệu trang gắn sai), V796 **không gửi** (FB24);
Bản đang chạy ở đúng tình huống đó gửi cho người đang mở. Đây là dừng một lượt gửi mà ta biết là nhầm người.

Chưa làm (để anh quyết sau khi có số đo): đọc được hết mà **không ai khớp** thì vẫn bấm người đầu như bản đang chạy, không dừng. Lý do: nếu Facebook đổi
dạng bản ghi thì mọi lượt sẽ rơi vào nhánh này, dừng là mất các lượt đang gửi được.

## Thử trên Page Flyby thật 15/12/2026 (tài khoản thử, chỉ đọc, không gõ, không gửi)

Nạp nguyên mã chạy trong trang của khối V796 vào trang hộp thư thật rồi gọi từng bước:

- Gõ tên của cặp trùng tên: bước đọc ra 2 người, 2 mã người khác nhau, trùng mã trong danh sách cuộc trò chuyện của trang.
- Đối chiếu: số `…4320` khớp đúng người thứ hai, số `…3263` khớp đúng người thứ nhất, một số không có thật không khớp ai. Một người phải tải mã
  trang (1,57 giây), người kia có sẵn trong mã trang đang mở; lần hỏi lại dùng bản đã đọc. Danh sách kết quả vẫn mở sau khi tải.
- Bấm theo mã người thứ hai: danh sách lọc còn 1 dòng, mã người của dòng đúng người đó; bấm dòng thì địa chỉ trang đổi sang đúng mã người đó
  (`thread_type=FB_MESSAGE`), tên khung chat khớp. Xoá ô tìm kiếm, ô nhập tin vẫn trống.
- Tải mã trang của một cuộc trò chuyện **chưa đọc** (đúng yêu cầu khối gửi): cuộc trò chuyện vẫn "chưa đọc" sau 5 giây và sau khi tải lại
  trang. Bước đối chiếu không làm Page mất dấu tin chưa đọc của những người trùng tên được xem qua.
- Chưa dựng được trên Flyby: danh sách đã lọc hiện cùng lúc hai dòng Messenger trùng tên (sau khi bấm đúng người chỉ còn một dòng). Nhánh bấm
  dòng theo mã người mới kiểm trên hộp thư giả; việc đọc mã người từ dòng đã lọc thì đã đúng trên trang thật.

Trước đó (cùng ngày): số `t_` trong bản ghi khớp kho trên máy 7/7 cuộc trò chuyện, gồm một cuộc cũ không nằm đầu danh sách.

## Kiểm

- `CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/engine-v2-facebook/v796-smoke.cjs` (`V796_ONLY=sql | chromium | new | mutate`):
  PostgreSQL 17 (nguyên văn migration / bản gỡ; V796 từ chối khi khối còn ở V779 hoặc V795; gỡ V797 / V795 khi còn V796 bị từ chối); Chromium hộp
  thư giả của bài kiểm V773 (thêm mã người gắn vào phần tử, mã trang có bản ghi, trả lời yêu cầu tải mã trang): 90 ca V773 + 5 ca V779 + 11 ca V795
  + 14 ca V797, mỗi ca chạy không có số và có số (240 lượt) đều như V797 từng bước; 36 ca trùng tên mới; 17 bản làm hỏng đều bị bắt.
- `node scripts/page-inbox-conversation-number-smoke.cjs` (16 nhóm, kho SQLite tạm, tự chạy bằng Electron; có so với bản tính độc lập trên kho ngẫu nhiên
  và đo kho 30.000 khách).
- `FB_DESKTOP_ONLY=V796 CHAT_REPO=… LC_ALL=C node scripts/engine-v2-facebook/desktop-fb-smoke.cjs`: bộ lập lịch thật đưa số vào lượt khi kho có;
  kho không có, lỗi đọc hay giá trị sai dạng thì không có biến và kết quả lượt không đổi; loại chiến dịch khác không đọc kho.
- Chạy lại `v773`–`v779`, `v795` (dùng chung hộp thư giả), `campaign-engine-desktop-smoke.cjs`, `engine-v2-server-runtime-scheduler-smoke.cjs`,
  `scenarios.cjs --seeds 2 --interrupt 0.05 --pages 2`, hai typecheck và `electron-vite build`.

Kết quả 15/12/2026 (Mac, Chrome thật), trên nền V797: `v796-smoke` đạt trọn bộ (55 nhóm PASS, 17/17 bản làm hỏng bị bắt, 240 lượt ca cũ chạy như
V797 từng bước); `v797-smoke` 35 đạt; `desktop-fb-smoke.cjs` 168/168; bộ sinh `--check` đạt. Chạy trước đó trên nền V795 (mã TS và hộp thư giả
không đổi từ đó, trừ 3 dòng của V797): `v773` 90 ca + 44 bản làm hỏng (chạy theo `V773_PART`, bài này tự cắt ở 90 giây nếu chạy liền), `v774`–`v779`,
`v795` đạt; bài kho khách 10/10; Desktop 13/13, App Server 16/16, kịch bản sự cố 0 vi phạm; typecheck 0 lỗi; build đạt (không tách thêm tệp ở
`out/main`). Kho khách inbox Page đã nằm sẵn trong gói App Server qua `contactLoader`, nên import mới không thêm module nào vào gói Server; App Server
không chạy loại chiến dịch này.

## Chạy thử trọn đường trong app thật 15/12/2026 (sau apply, có gửi thật)

Anh cho phép gửi thật 2 tin cho cặp khách trùng tên trên Flyby. App dev chạy từ nhánh này (`npx electron-vite dev --remoteDebuggingPort 9333`, điều khiển
`window.electronAPI` qua Playwright `connectOverCDP`), nhân viên thử của tổ chức 1, tài khoản fb LD. Chiến dịch 77688 nhân bản từ chiến dịch thử 12359
của anh (`cloneCampaign`), xoá 3 khách cũ, thêm cặp trùng tên từ kho khách trên máy (`addCampaignInputDataRows`), bỏ ảnh, nội dung "hi", rồi Tiếp tục.

| Lượt | Khách | `sameName.search` | Kết quả |
|---|---|---|---|
| 16:56:55 | số cuộc trò chuyện …4320, đứng **thứ hai** ở kết quả tìm kiếm | `people 2, checked 2, matched, 2.851 ms, source fetch` | thành công |
| 16:57:51 | số …3263, đứng đầu | `people 2, checked 1, matched, 1 ms, source known` | thành công |

Kiểm lại trên hộp thư Flyby (chỉ đọc): hai cuộc trò chuyện cùng tên, một cuộc có tin cuối "hi" lúc 16:56 và bản ghi chứa số …4320, cuộc kia "hi"
lúc 16:57 và bản ghi chứa số …3263. Mỗi người nhận đúng tin của mình; bản V797 sẽ bấm người đầu ở lượt 16:56, tức cả hai tin vào một người.
Cả hai lượt danh sách đã lọc chỉ còn 1 dòng (`rowPick.rows` 1), khung chat khớp tên ngay lần đọc đầu.

Production 8 phút đầu sau apply (16:53:38–17:01:31, bản app của khách chưa có biến nên chạy như V797 và chỉ thêm số đo): 65 lượt của khách, 65 gửi
được, 0 lỗi, 0 chiến dịch dừng. **15 / 65 lượt (10 chiến dịch) gặp từ 2 người trùng nguyên tên ở kết quả tìm kiếm** và vẫn bấm người đầu: 6 lượt có
2 người, 1 lượt 3, 3 lượt 4, 2 lượt 5, 3 lượt có 15 / 17 / 21 người. Trước V796 không đo được số này.
Đọc lại lúc 17:14 (20 phút, 171 lượt của khách, 166 gửi được): 34 lượt gặp trùng tên ở kết quả tìm kiếm, 33 lượt vẫn gửi (cho người đầu); 0 lượt
trùng tên ở danh sách cuộc trò chuyện, 0 FB61. Tức chỗ "chưa gửi để tránh gửi nhầm người" (FB61, bước chọn dòng) gần như không bao giờ tới lượt, vì
bước tìm kiếm đã bấm một người cụ thể trước đó.

## Áp dụng, gỡ, theo dõi

- Migration chỉ dữ liệu, không làm PostgREST nạp lại schema. Desktop đọc code khối từ DB mỗi lượt nên có hiệu lực ngay với mọi bản app; với bản
  app chưa có biến thì chỉ thêm số đo. Gỡ: chạy bản gỡ (trả khối về đúng V797, xoá dòng sổ). Gỡ V797 hoặc V795 thì phải gỡ V796 trước.
- Đã apply 16:53:38 VN 15/12/2026 (biên nhận ở `migrations/snapshots/engine-facebook-v796/`).
- Phần nhận đúng người cần bản Desktop có biến (chưa build).
- Theo dõi: `scripts/engine-v2-facebook/v796-report.sql` (chỉ đọc; theo chiến dịch, trước / sau lúc apply): số lượt có người trùng tên, lượt chưa
  có số, lượt nhận đúng người, lượt không đọc được mã người, lượt không ai khớp, lượt dừng vì khung chat là người khác.
  Ngay sau apply cột `trung_ten` cho biết thật sự bao nhiêu lượt đang bấm người đầu khi có nhiều người trùng tên.

## Giới hạn

- Kho khách chỉ có trên máy đã quét (12.1.0: theo đúng tài khoản đã quét; bản sau: mọi tài khoản cùng tổ chức trên máy). Chiến dịch chạy trên máy khác, hoặc khách bị xoá hẳn khỏi kho, thì như bản đang chạy.
  Khách đã quét từ trước không phải quét lại: bước quét lưu mã cuộc trò chuyện từ bản đầu tiên của tính năng (`eb7b5629`, 25/05/2026) và bỏ qua
  khách không có mã (`mapPageInboxConversation`); kho trên máy thử 15/12: 2.318 / 2.318 khách có mã, kể cả lô quét 25/05.
- Mỗi người trùng tên chưa đọc tốn một lần tải mã trang (khoảng 1,5 giây); trang giữ lại bản đã đọc tới khi tải lại.
- Dạng bản ghi và cách trang gắn dữ liệu là của Facebook, có thể đổi. Khi đó khối tự về cách của bản đang chạy; cột `khong_doc_ma_nguoi` / `khong_ai_khop` của
  câu theo dõi sẽ tăng.
- Hai khách trùng tên mà Facebook chỉ hiện một người ở kết quả tìm kiếm thì bước này không chạy (chỉ có một ứng viên).
- Khối chỉ đối chiếu khi có 2–6 người trùng tên. Số đo production 15/12: 3 / 15 lượt trùng tên có 15–21 người, các lượt đó vẫn chạy như bản đang chạy
  (bấm người đầu). Nâng mức này thì mỗi người thêm một lần tải mã trang (~1,5–1,9 giây), hạn chung của bước đối chiếu đang là 30 giây.
