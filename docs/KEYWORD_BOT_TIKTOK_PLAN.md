# Bot từ khoá cho tin nhắn TikTok

> **Trạng thái:** phương án bản 2 (14/12/2026). Anh đã chốt 4 câu (mục 9); đợt 0 thử thật đạt (mục 1.5). **Anh bảo "Code đi" 14/12: đã code ở nhánh
> `claude/tiktok-keyword-bot-42a67e` (commit `24c68cca` đã đẩy GitHub 14/12 theo yêu cầu "Commit và đẩy"; [PR #1008](https://github.com/aligoinc/akaAgent/pull/1008) vào `dev_3` mở 14/12 theo yêu cầu "Mở PR", **đã merge 16:27 VN 14/12** theo yêu cầu "Merge", `dev_3` `a1644e39`), **V782 đã apply akachat 16:33:38 VN 14/12** (anh: "Apply V782 đi"; [biên nhận](../migrations/snapshots/keyword-bot-tiktok-v782/apply-receipt.json)), công tắc `tiktok_dm` mở cho tổ chức 1 từ 16:44:21 VN 14/12 (anh: "Bật tổ chức 1"); tình trạng ở mục 10.**
> Anh yêu cầu 14/12/2026: "Chatbot từ khóa: Tin nhắn tiktok. Tương tự như tin nhắn fb".
> Đọc code `dev_3` `cd3d9b96`; DB `akachat` chỉ đọc. Bot Facebook đang chạy: [KEYWORD_BOT_FACEBOOK_PLAN.md](KEYWORD_BOT_FACEBOOK_PLAN.md),
> [KEYWORD_BOT_DB_V692.md](KEYWORD_BOT_DB_V692.md).
>
> Nhãn nguồn: **[thử]** em mở trang thấy 14/12 (chỉ đọc, không gửi gì); **[đã đo]** đo ở Comment seeding
> ([TIKTOK_COMMENT_SEEDING_PLAN.md](TIKTOK_COMMENT_SEEDING_PLAN.md) mục 3.5); **[ngoài]** nguồn ngoài, chưa kiểm.

## 0. Yêu cầu, em hiểu như sau

Bot từ khoá Facebook trả lời tin Messenger của tài khoản Facebook cá nhân. Làm **y hệt cho tin nhắn TikTok** của tài khoản TikTok
trong app: cùng trang "Bot từ khoá", cùng quy tắc (điều kiện Và / Hoặc, khớp nguyên từ, bỏ dấu, `{a|b}`, tên khách, ngày), cùng cách gom
câu hỏi (khách ngừng nhắn 20 giây), cùng nhật ký, loại trừ khách, khoảng cách tối thiểu, xin gửi ở DB chống trùng. Chỉ chạy trong app
Desktop khi app mở. Không tính hạn mức, không đụng chiến dịch.

**Chỉ khác ở "cổng" TikTok**: cách nghe tin mới, cách mở đoạn chat và gửi. Phần dưới nói chỗ khác.

## 1. TikTok web hôm nay (nghiên cứu 14/12/2026)

Mở `tiktok.com/messages` bằng phiên tài khoản thử 14842 (`@kjuenn`, uid `6913855099128759297`) lưu trong akaAgent, bằng một cửa sổ
Electron ẩn của repo (cùng phân vùng `persist:account_14842`, tắt tiếng), đọc mạng bằng `webContents.debugger`. Không bấm gì ngoài một
lần mở đoạn chat với tài khoản thử `@ke77299` (tin cũ, đã đọc), không gõ, không gửi.

### 1.1 Tin nhắn đi qua đâu

| Phần | Kết quả |
|---|---|
| Kênh thời gian thực | Websocket `wss://im-ws-sg.tiktok.com/ws/v2`, khung nhị phân protobuf, phần thân nén gzip [thử]. Đây là bộ IM chung của ByteDance (cùng khuôn Douyin) |
| Tải tin | `im-api-sg.tiktok.com/v2/message/get_by_user_init` lúc mở trang (tin mới của mọi đoạn chat), `/v1/message/get_by_conversation` khi mở một đoạn chat; protobuf [thử] |
| Ký | Không phải tự gọi: app chỉ **đọc khung trang tự nhận** qua `webContents.debugger` (`Network.webSocketFrameReceived`), như Comment seeding đọc phản hồi trang [thử] |
| Giải được | Đọc được bằng bộ giải protobuf nhỏ không cần lược đồ. Một tin: mã đoạn chat `0:1:<uid nhỏ>:<uid lớn>` (trường 1), mã tin máy chủ (3), loại tin (6: **7 = chữ**, 8 = chia sẻ video, 1 = dòng hệ thống), **uid người gửi** (7), nội dung JSON (8: `{"aweType":0,"text":"…"}`), giờ tạo ms (10), `sec_uid` người gửi (14), phần mở rộng (9) [thử] |
| Tin chờ của người lạ | Tin có phần mở rộng `stranger`, `a:msg_req_type: 1`, tắt đẩy thông báo; chấp nhận xong có dòng hệ thống "Yêu cầu trò chuyện đã được chấp nhận…" (`stranger_unlimit`) [thử: đoạn chat cũ của `@ke77299` ngày 01/12] |
| Tin của mình từ điện thoại | Cũng về cùng kênh, người gửi là uid của mình (`source_aid` 1180 = app điện thoại, 1988 = web) [thử] ⇒ biết được nhân viên đã trả lời |

So với Facebook: Messenger báo tin qua `BroadcastChannel` trong trang (đọc bằng script trong trang); TikTok phải đọc khung websocket
từ tiến trình chính. Bù lại, tin TikTok có sẵn mã đoạn chat, uid người gửi, giờ và đủ chữ ngay trong gói.

### 1.2 "Đã xem"

| Thao tác | Gửi lên TikTok |
|---|---|
| Mở `/messages`, đứng ở danh sách 20–60 giây | **Không** có lệnh đánh dấu đã đọc [thử, chưa có tin mới tới trong lúc đó] |
| Bấm mở một đoạn chat | Gửi ngay lệnh 304 qua websocket (mã đoạn chat + chỉ số tin đã đọc) [thử] ⇒ khách thấy "Đã xem" (nếu khách bật), đoạn chat thành đã đọc trên điện thoại nhân viên |

**Khác Facebook:** mở đoạn chat Messenger không làm khách thấy "Đã xem"; TikTok thì có. Nên bot **chỉ nghe ở danh sách**, chỉ mở đoạn
chat khi đã được DB cho gửi; tin không khớp thì không mở, khách không thấy "Đã xem", nhân viên vẫn thấy chưa đọc. Sau khi bot trả lời
thì đoạn chat đó thành đã đọc trên điện thoại nhân viên (không tránh được; Facebook không bị).

### 1.3 Danh sách và khung chat (DOM)

- Danh sách: `[data-e2e="dm-new-conversation-item"]` có `data-conv-id` (= mã đoạn chat), tên `dm-new-conversation-nickname`, tin cuối,
  giờ; danh sách ảo (chỉ dựng ~8 dòng đang thấy) [thử]. Nút "Tin nhắn" ở menu có chấm đỏ khi có tin chưa đọc.
- **Mở thẳng đoạn chat theo uid:** `https://www.tiktok.com/messages?u=<uid>` (đúng link nút "Tin nhắn" ở trang tài khoản dùng) [thử].
  Đường dẫn không đổi khi bấm chọn đoạn chat trong danh sách.
- Khung chat: tin `dm-new-chat-item` / `dm-new-message-text`, ô nhập Draft.js `[data-e2e="dm-new-input-editor"]`
  (`contenteditable`, nhãn "Gửi tin nhắn..."), **nút gửi tệp `dm-new-media-btn`** + hộp `dm-new-select-media-modal` [thử].
- Chuỗi chữ của trang [thử]: "Yêu cầu tin nhắn", "Bạn nhận được %d yêu cầu", nút "Chấp nhận"; "Chấp nhận yêu cầu này sẽ cho phép bạn trả
  lời cuộc trò chuyện này ngay lập tức. Tài khoản này có thể gửi cho bạn tối đa …"; gửi tệp: "Chọn tối đa 9 mục", ảnh tối đa N MB, video
  ≤ 15 giây; bị chặn: "Tin nhắn này đã vi phạm Nguyên tắc Cộng đồng…", "Tài khoản này đã bị đình chỉ và không thể nhận được tin nhắn",
  "Bạn đã chặn tài khoản này"; "Loại tin nhắn này không được hỗ trợ…" (web không đọc được một số loại tin).
- Ai nhắn được cho ai (cài đặt quyền riêng tư) [thử: chữ trang cài đặt]: bạn bè (follow nhau), người mình follow, người có thể biết nhắn
  thẳng; người khác vào "Yêu cầu tin nhắn" hoặc bị chặn tuỳ cài đặt của chủ tài khoản.

### 1.4 Chưa biết, phải thử thật (đợt 0, mục 8)

1. Gói websocket khi **có tin mới tới** lúc đang ở danh sách: khuôn gói đẩy, và trang có tự gửi lệnh đã đọc không.
2. Tin chờ của người lạ: hiện ở đâu trên web, mở mục "Yêu cầu tin nhắn" hay mở đoạn chat chờ có làm khách thấy "Đã xem" không, bấm
   "Chấp nhận" rồi có ô nhập ngay không (Facebook đã hỏng chỗ này lần đầu, V695).
3. **Tin gửi từ cửa sổ Electron của app có tới người nhận không.** Comment gửi từ Electron bị TikTok giữ ("Shark", chỉ người đăng thấy)
   [đã đo]; tin nhắn có bị như vậy không thì chưa biết. Đây là rủi ro lớn nhất: nếu bị giữ thì bot không có giá trị.
4. Gửi ảnh từ web: chọn tệp (không có `input[type=file]` sẵn trong DOM lúc chưa mở hộp), thứ tự chữ / ảnh.
5. Phản hồi gửi tin (lệnh 100 qua websocket hoặc `im-api`): đọc được trạng thái "đã gửi" / "bị chặn" không.

### 1.5 Kết quả đợt 0 (14/12/2026, 13:36–14:00 VN; anh cho phép, mục 9 câu 1)

Anh nhắn từ `@ke77299` (uid `7040416799246484481`, đã từng chấp nhận yêu cầu trò chuyện ngày 01/12, nên **chưa thử tin chờ của người
lạ**) vào `@kjuenn` (14842). Em nghe bằng cửa sổ Electron ẩn của repo, phiên 14842 lưu trong akaAgent (app akaAgent tắt), rồi gửi đúng
2 tin tới `@ke77299`.

| Ca | Kết quả |
|---|---|
| Tin tới lúc đang nghe ở danh sách | Lệnh **500** trên websocket của trang, trễ < 1 giây so với giờ gửi, đủ chữ (`akabot thử 2`, `còn hàng k`); mỗi tin tới 2 gói (hai kết nối), lọc trùng theo mã tin máy chủ. Phần mở rộng có `s:is_stranger: "false"`, `chat_scene: "normal"` |
| Tin tới lúc chưa mở trang (app tắt) | Mở trang thì `get_by_user_init` trả đủ cả 4 tin (`hi`, `akabot thử 1`, `giá bao nhiêu vậy`, `😃`), đủ chữ, giờ, người gửi |
| "Đã xem" khi nghe | 25 phút nghe không có lệnh đã đọc nào; danh sách vẫn hiện chưa đọc (đếm 4 → 6) |
| Mở đoạn chat bằng `messages?u=<uid>` (cửa sổ ẩn) | Đúng đoạn chat được chọn (`aria-selected`), ô nhập sẵn, **không gửi lệnh 304** trước khi gửi tin (bấm chọn trong danh sách thì có, mục 1.2) |
| Gửi chữ | `focus()` ô Draft.js → `webContents.insertText` → Enter (`sendInputEvent`): đúng chữ, gửi bằng lệnh **100**; máy chủ lưu tin (`im_callback_status_code: 0`). Gửi xong đoạn chat thành đã đọc |
| Gửi ảnh | Bấm `label` trong `dm-new-media-btn` bằng **chuột thật qua CDP** (`Input.dispatchMouseEvent`; `click()` giả lập không mở hộp chọn tệp), chặn hộp chọn tệp bằng `Page.setInterceptFileChooserDialog` rồi `DOM.setFileInputFiles`; hộp "Gửi tập tin" có nút "Thêm" / "Gửi (1)"; bấm "Gửi (1)" thì ảnh tải lên `imagex-upload-sg`, lệnh 100, máy chủ trả xác nhận `OK`, ảnh hiện trong đoạn chat |
| Người nhận có thấy không (tin có bị giữ như comment không) | **Anh xác nhận ở `@ke77299`: thấy đủ 2 tin** (14/12). Tin nhắn gửi từ Electron **không** bị giữ như comment |

Lỗi của script thử (không phải TikTok): bộ đọc số protobuf thiếu kiểm tra hết dữ liệu nên lặp vô tận khi ghi log gói gửi đi, làm treo hai lần
ngay sau khi gửi; lần đầu ảnh chưa đi (máy chủ không có tin ảnh). Bộ giải gói của bot phải chặn đọc quá cuối và giới hạn độ sâu.

Còn chưa thử: tin chờ của người lạ (cần một tài khoản chưa từng nhắn `@kjuenn`), nhiều ảnh, Windows, chạy lâu.

## 2. Luồng chạy (giống Facebook, khác ở chữ đậm)

1. **Nghe ở danh sách `/messages`, không mở đoạn chat.** Mỗi tài khoản TikTok bật bot một cửa sổ ẩn (cùng `persist:account_<id>`, tắt
   tiếng, không focus), cùng điều kiện mở / đóng như Facebook (công tắc, bot, tài khoản, quy tắc, đăng nhập). **Gắn `webContents.debugger`
   từ `about:blank` trước khi tải trang** (gửi lệnh CDP khi cửa sổ chưa có trang là treo [đã đo]), đọc khung websocket `im-ws`, giải ra
   tin. Đối chiếu bằng danh sách (chấm chưa đọc / tin cuối) mỗi 5 giây như Facebook để phát hiện kênh hỏng.
2. **Gom** như Facebook: tin chữ của khách (loại 7, người gửi ≠ mình) đếm 20 giây; tin của mình (không phải bot) = nhân viên đã trả lời.
   Tin không phải chữ (video chia sẻ, sticker, ảnh) không mở lượt gom, như Facebook.
3. **So khớp trên máy** bằng đúng `keywordBotMatch.ts`. Không khớp thì ghi nhật ký `no_match`.
4. **Xin gửi** ở DB (`runner_reserve`) như Facebook; `question_key` = mã tin máy chủ TikTok, `conversation_key` = mã đoạn chat,
   `customer_key` = uid khách.
5. **Gửi bằng cửa sổ gửi riêng** (cửa sổ nghe không điều hướng): mở `tiktok.com/messages?u=<uid>`; tin chờ thì bấm "Chấp nhận" (cách thử
   lại của V695); đọc lại tin cuối, có tin của mình sau câu hỏi thì thôi; `focus()` ô nhập rồi `page.insertText` (**không** `page.type` /
   `execCommand`: làm sập ô Draft.js của TikTok [đã đo ở ô comment]); Enter; ảnh qua nút gửi tệp. Xác nhận bằng **gói phản hồi gửi tin
   trên websocket** (hoặc tin của mình hiện trong khung), không thấy thì "không rõ", không gửi lại.
6. **Mở app / tải lại trang:** `get_by_user_init` trả các tin mới của mọi đoạn chat ⇒ xét được **cả các tin khách nhắn lúc app tắt**
   (Facebook chỉ có tin cuối), vẫn bỏ câu hỏi quá 15 phút.

Code nghe / gửi là **block trong DB** như Facebook: `[bot] tiktok_dm_listen` (bộ giải gói + đọc danh sách) và `[bot] tiktok_dm_reply`,
chỗ tìm phần tử ở `auto_elements`. TikTok đổi gói / giao diện thì sửa DB, không phát hành app. Bộ giải gói chạy trong `vm` ở tiến trình
chính (nhận khung websocket từ debugger), không chèn script vào trang TikTok (trang có bộ bảo mật `secsdk` / `_mssdk`).

## 3. Chỗ khác Facebook

| Chỗ | Facebook | TikTok |
|---|---|---|
| Nghe | `BroadcastChannel` trong trang Messenger | Khung websocket đọc bằng debugger ở tiến trình chính |
| Mở đoạn chat | Khách không thấy "Đã xem" | Bấm chọn trong danh sách thì gửi lệnh đã đọc; mở bằng `?u=` trong cửa sổ ẩn thì không (đợt 0) ⇒ vẫn chỉ mở khi đã được cho gửi |
| Mở đoạn chat theo khách | `facebook.com/messages/t/<UID>`, hay gặp nút "Tiếp tục" | `tiktok.com/messages?u=<uid>` |
| Mở lại app | Chỉ tin cuối mỗi đoạn chat | Có các tin mới của mọi đoạn chat |
| Danh tính Page (`i_user`) | Có, bot đứng yên | Không có |
| Hộp PIN khôi phục lịch sử, đoạn chat chưa mã hoá | Có | Không có |
| Ô nhập | Lexical, gõ bằng `page.type` | Draft.js, phải `focus()` + `page.insertText` |
| Ảnh | Thả tệp vào ô nhập | Nút gửi tệp, tối đa 9 mục (đợt 0 thử) |
| Tên khách `#{FULL_NAME}` | Tên Messenger | Tên hiển thị TikTok (`nickname`) |
| Bị hạn chế | Câu "Bạn đã đạt giới hạn về số tin nhắn đang chờ" ⇒ tạm dừng 24 giờ | Chưa thấy dấu hiệu chắc chắn; captcha / bị đăng xuất ⇒ dừng tài khoản như Comment seeding; tin "vi phạm Nguyên tắc Cộng đồng" ⇒ chỉ lượt đó lỗi |
| Ai được dùng | Gói Facebook còn hạn | TikTok không có gói: tổ chức bật `tiktok.campaigns` (như Comment seeding) |
| Trình duyệt bị nhận ra | Không | Comment từ Electron bị giữ; **tin nhắn thì không** (đợt 0, mục 1.5) |
| Tài khoản Doanh nghiệp | — | Có API chính thức Business Messaging (webhook tin tới, trả lời qua API, chạy ở máy chủ, phải được TikTok duyệt quyền) [ngoài: Infobip, Chatwoot, respond.io]. Không làm ở đợt này |

## 4. Dữ liệu và RPC

V692 đã thiết kế nhiều kênh (kênh nằm ở nơi áp dụng, khoá chống trùng kèm kênh, app gửi danh sách kênh nó hiểu). **Không thêm bảng.**
Một migration mới (số lấy ngay trước khi apply, kiểm sổ `akachat` và mọi nhánh; V780 / V781 đã có người giữ):

| Đổi | Chi tiết |
|---|---|
| CHECK kênh | `auto_keyword_bot_targets_channel_check` (bảng duy nhất có CHECK kênh): thêm `tiktok_dm`; các hàm đang lặp `ARRAY['facebook_messenger']` (`aka_agent_keyword_bot` quyền, `_owned_account`) thêm nhánh TikTok. **Đổi ràng buộc = DDL, PostgREST nạp lại schema ⇒ apply ngoài giờ làm việc, khi anh bảo** |
| Công tắc | `keyword_bot.channels.tiktok_dm` (`audience` như Facebook), apply ở `off` |
| Quyền | Kênh `tiktok_dm` mở khi công tắc mở **và** `aka_agent_tiktok_org_enabled(org)` (thay cho kiểm gói Facebook) |
| Tài khoản chọn được | `auto_accounts.flatform_type = 'tiktok'` của nhân viên |
| Block, element | `[bot] tiktok_dm_listen`, `[bot] tiktok_dm_reply`; element nút Chấp nhận, ô nhập, nút gửi tệp, câu bị chặn / tài khoản đình chỉ |
| Lý do mới | `blocked_by_tiktok` (tin vi phạm), `recipient_suspended`, `cannot_message` (quyền riêng tư của khách), `verify_required` (captcha) |

App Desktop cũ chỉ báo hiểu `facebook_messenger` nên DB không giao nơi áp dụng TikTok cho app cũ (đã có trong V692). Trang bản cũ gặp
bot có tài khoản TikTok: DB đã chỉ trả nơi áp dụng thuộc kênh app hiểu, nên không lưu đè mất.

## 5. Bộ chạy Desktop

- `src/main/services/keywordBot/`: tách "cổng" theo kênh. `MessengerSession` thành giao diện chung `KeywordBotChannelSession`
  (nghe / gửi / danh tính); `createSession` chọn theo `target.channel`. Thêm `tiktokDmSession.ts` (cửa sổ ẩn + debugger + vm giải gói) và
  phần đọc sự kiện TikTok (`parseTiktokDmItem`, giờ lấy từ trường giờ tạo thay vì mã tin Facebook).
- `keywordBotRuntime.ts`, `keywordBotGather.ts`, bộ so khớp, nhật ký, ảnh lỗi (`keywordBotEvidence.ts`) dùng lại, chỉ bỏ chỗ viết cứng
  Messenger.
- Comment seeding TikTok, Bot trả lời comment TikTok (phiên khác) và bot cùng mở một tài khoản: mỗi bên cửa sổ riêng, chung phân vùng.

## 6. Trang (chỉ trong app Desktop)

Cùng trang "Bot từ khoá". Menu hiện khi có ít nhất một kênh mở cho nhân viên (hiện chỉ xét Facebook). Tab "Tài khoản áp dụng" có thêm
tài khoản TikTok, ghi nền tảng cạnh tên. Câu chữ đang viết "Facebook" (trạng thái, lý do) đổi theo kênh của tài khoản; câu mới đưa anh
duyệt từng câu trước khi code trang (mục 9, đợt sau).

## 7. Rủi ro

| Rủi ro | Cách giảm |
|---|---|
| Tin gửi từ Electron bị TikTok giữ như comment | Đợt 0 (14/12): người nhận thấy đủ tin chữ + ảnh. Theo dõi lại khi chạy nhiều tài khoản |
| Tài khoản bị hạn chế vì trả lời tự động / trình duyệt lạ | Chỉ trả lời người vừa nhắn; khoảng cách tối thiểu; captcha thì dừng tài khoản |
| TikTok đổi khuôn gói websocket | Bộ giải nằm ở block DB; không giải được gói nào lúc có tin (danh sách báo chưa đọc) thì "Không nghe được tin nhắn mới" |
| Debugger gắn vào trang | Trang không thấy được; một cửa sổ chỉ gắn được một debugger, nên cửa sổ nghe là cửa sổ riêng của bot |
| Mở đoạn chat làm khách thấy "Đã xem", nhân viên mất dấu chưa đọc | Chỉ mở khi đã được cho gửi |
| App tắt thì bot không trả lời | Như Facebook, nói rõ trên trang |

## 8. Các đợt

| Đợt | Nội dung | Điều kiện |
|---|---|---|
| 0 | Thử thật (mục 1.4): anh nhắn từ tài khoản của anh vào `@kjuenn` (14842), em chỉ nghe; rồi `@kjuenn` gửi 1–2 tin trả lời (chữ + 1 ảnh) tới tài khoản của anh; anh xem phía người nhận có tới không | Anh cho phép gửi tin thật; tắt app akaAgent lúc thử |
| 1 | Migration (công tắc tắt), block + element, cổng TikTok trong bộ chạy, trang | Đợt 0 đạt; anh duyệt câu chữ |
| 2 | Thử trọn đường trong app dev với tổ chức 1, tin chờ của người lạ, chạy lâu, Windows | |
| 3 | Mở theo công tắc | Anh bảo |

## 9. Câu cần anh chốt

**Anh đã chốt 14/12/2026** (hộp chọn):

| # | Câu hỏi | Chốt |
|---|---|---|
| 1 | Đợt 0 thử thật | **Cho thử, `@kjuenn` (14842) gửi tối đa 2 tin** (1 chữ, 1 ảnh) tới tài khoản của anh; anh nhắn vào `@kjuenn` để em nghe |
| 2 | Tin của người lạ ở "Yêu cầu tin nhắn" | **Khớp thì chấp nhận và trả lời** (như Facebook); không khớp thì không chấp nhận, không mở |
| 3 | Bot chung hay tách theo nền tảng | **Một bot gán được cả tài khoản Facebook lẫn TikTok**; tab Tài khoản áp dụng ghi nền tảng cạnh tên |
| 4 | Ai được dùng | **Tổ chức bật `tiktok.campaigns` + công tắc riêng `keyword_bot.channels.tiktok_dm`** (apply ở `off`, mở dần như Facebook) |

**Câu cho khách anh duyệt 14/12/2026** (hộp chọn, sau đợt 0; các câu khác giữ nguyên của Facebook / Chat Web):

| Chỗ | Câu (tài khoản TikTok) |
|---|---|
| Trạng thái | Đang chạy · Đang mở Tin nhắn TikTok · Chưa đăng nhập TikTok · TikTok yêu cầu xác minh tài khoản · Không nghe được tin nhắn mới · TikTok hạn chế nhắn tin, chạy lại lúc {giờ} · Không mở được Tin nhắn TikTok |
| Lý do trong Nhật ký chạy | TikTok hạn chế nhắn tin (`account_paused`) · TikTok báo lỗi khi gửi (`send_failed`) · TikTok chặn tin này vì vi phạm Nguyên tắc Cộng đồng (`blocked_by_tiktok`) · Tài khoản của khách đã bị đình chỉ (`recipient_suspended`) · TikTok không cho nhắn tin cho người này (`cannot_message`) · cột lỗi: TikTok báo lỗi hoặc chưa rõ đã gửi |

("Tin nhắn TikTok" theo tên mục trên TikTok web, như bản Facebook ghi "Messenger".)

Tin chờ của người lạ: anh chốt **thử sau, khi code xong** (đợt 2, app dev, anh kiếm một tài khoản lạ); code theo cách đã sửa của Facebook ở V695.

## 10. Tình trạng code (14/12/2026, anh: "Code đi")

Nhánh `claude/tiktok-keyword-bot-42a67e` (worktree `.claude/worktrees/tiktok-keyword-bot-42a67e`, dựng trên `dev_3` `cd3d9b96`), commit `24c68cca` đã đẩy GitHub 14/12 theo yêu cầu ("Commit và đẩy"), [PR #1008](https://github.com/aligoinc/akaAgent/pull/1008) mở 14/12 (đã trộn `dev_3` mới, chạy lại bài kiểm), đã merge `dev_3` 16:27 VN 14/12 theo yêu cầu ("Merge"; `a1644e39`). Số V782 kiểm lại 14/12 16:2x VN: sổ akachat có V780 / V781 / V783 / V784, phiên tiktok-event-bot giữ V786 / V787 ⇒ V782 còn trống; vẫn kiểm lại ngay trước khi apply.

| Phần | File | Kiểm |
|---|---|---|
| DB | [V782](../migrations/migration_v782_keyword_bot_tiktok.sql) + [gỡ](../migrations/rollback_v782_keyword_bot_tiktok.sql), sinh bằng `node scripts/build-v782-sql.cjs`. **Số tạm**: lấy lại ngay trước khi apply. CHECK kênh thêm `tiktok_dm` (DDL ⇒ ngoài giờ), hai hàm `private.aka_agent_keyword_bot_channels` / `_owned_account` (kiểm md5 bản V692 trước khi thay), công tắc `keyword_bot.channels.tiktok_dm` = `off`, block `[bot] tiktok_dm_listen` / `_reply`, 7 element `TiktokDm*`; dùng lại `tiktok_captcha` | `LC_ALL=C node scripts/keyword-bot/v782-smoke.cjs` 13/13 (PG17: apply / gỡ / apply lại, hàm sửa tay thì dừng, quyền theo `tiktok.campaigns` + gói, app cũ không thấy kênh TikTok và lưu trang cũ không mất tài khoản TikTok, một bot cả hai kênh, xin gửi / báo / nhật ký / loại trừ kênh TikTok, tắt kênh) |
| Bộ giải gói | `src/main/services/keywordBot/tiktokDmDecode.ts` (thuần) | `node scripts/keyword-bot/tiktok-smoke.cjs [--fuzz 20000]` 9/9: 4 khung websocket thật (`scripts/keyword-bot/tiktok/fixtures/ws-frames.json`, chỉ tài khoản thử, không token), gói tự dựng, 20.000 gói hỏng (chậm nhất 2 ms, không ném lỗi, không bịa tin), bộ chạy thật với cửa sổ TikTok giả |
| Cửa sổ TikTok | `src/main/services/keywordBot/tiktokDmSession.ts` (lớp con của `ElectronMessengerSession`: cửa sổ nghe gắn debugger, UA gốc của app; phần gửi dùng chung) | `node_modules/.bin/electron scripts/keyword-bot/tiktok-electron-smoke.cjs` 15/15 (trang TikTok giả `tiktok/fake-tiktok-messages.html` + websocket cục bộ đẩy khung thật: REST lúc mở, gói đẩy, khung rác, đối chiếu chưa đọc, captcha, mất cookie, mở lại, gửi chữ nhiều dòng (dán), dán không ăn thì gộp, ảnh qua hộp chọn tệp trong cửa sổ ẩn, nhân viên đã trả lời, tin chờ Chấp nhận (bấm lại), sai đoạn chat, khách bị đình chỉ, Enter không gửi, TikTok chặn tin, dừng giữa chừng) |
| Block | `scripts/keyword-bot/tiktok/listen-state.page.js`, `listen-probe.page.js`, `tiktok-dm-reply.block.js` | như trên |
| PageController | `chooseFiles(selector, files)` (bấm thật qua CDP + chặn hộp chọn tệp), `sendKey('Enter' \| 'Backspace' \| 'SelectAll' …)` (phím thật) | như trên |
| Bộ chạy | `keywordBotRuntime.ts`: kênh tự trả sự kiện (`drain().events`) và vị trí trang (`drain().location`); Messenger giữ đường cũ. `keywordBotHost.ts` chọn cửa sổ theo kênh. App gửi `channels: ['facebook_messenger', 'tiktok_dm']`; bộ chạy bật khi có gói Facebook **hoặc** `tiktokEnabled` | `runtime-smoke` 43/43, `host-smoke` 5/5 (thêm ca chỉ bật TikTok), `match-golden` 200/200, `v692-smoke` 28/28, `v693-smoke` 5/5, `v695-smoke` 5/5, `messenger-electron-smoke` 27/27 |
| Trang | Nhãn "Facebook" / "TikTok" cạnh tên tài khoản khi tổ chức bật TikTok; câu trạng thái / lý do / cột lỗi theo kênh (câu anh duyệt mục 9); menu hiện cả khi chỉ bật TikTok | `run-keyword-bot-ui-smoke.cjs` 22/22 (thêm ca TikTok). Ca Facebook "quy tắc" / "ảnh" / "bật bot" chập chờn khi máy tải nặng (load ~14), chạy lại thì đạt |

**Giả lập buổi bán hàng** (14/12, anh: "Làm cả hai"; `LC_ALL=C node_modules/.bin/electron scripts/keyword-bot/tiktok-shop-day-electron.cjs --seed N --minutes 5 --customers 12`): bộ chạy thật,
cửa sổ TikTok thật của app, RPC V692 + V782 thật trên PG17, TikTok giả "sống" (`tiktok/fake-tiktok-live.html`; máy chủ giả đẩy khung protobuf như im-ws, mỗi tin hai gói, thêm gói
"của mình" không hiện sau khi gửi; Enter và Shift+Enter đều gửi như thật). 2 tài khoản × 12 khách, nhân viên chen trả lời, người lạ (Chấp nhận), câu nhiều dòng, ảnh, gửi lỗi / treo
(10% ở tài khoản thứ hai), trang sập, mất mạng 12 giây, sửa quy tắc, DB mất 8 giây, mở lại app.

| Hạt | Câu hỏi | Lần bấm gửi | Kết quả | Từ tin cuối tới lúc gửi (giữa / p95 / lâu nhất) |
|---|---|---|---|---|
| 1 | 268 | 157 | sạch | 14,1 / 51,6 / 61,2 giây |
| 2 | 241 | 182 | sạch | 18,6 / 41,3 / 57,0 giây |
| 3 | 242 | 153 | sạch | 17,4 / 46,0 / 53,8 giây |

Kiểm: không gửi trùng, không gửi uid lạ, không gửi khi nhân viên đã trả lời, đúng quy tắc / nội dung / tên khách, sau khi sửa quy tắc dùng bản mới, mỗi câu khách hỏi đều có lượt
(kể cả qua trang sập, mất mạng, mở lại app: TikTok tải lại tin 15 phút gần nhất lúc mở trang; câu bị gộp chung với câu sau của khách thì tính là có). **Lỗi tìm ra và đã sửa:** mở lại
trang nghe đúng lúc còn mất mạng thì phần tải tin hỏng, websocket nối lại không đẩy tin đã lỡ ⇒ tin khách nhắn lúc đó không bao giờ được xét; nay trang nghe mở 20 giây chưa tải được tin
thì coi là mở hỏng, bộ chạy mở lại theo nhịp chờ (`restLoaded`).

**Nghe thật 60 phút, chỉ đọc** (14/12, 15:13–16:14 VN; anh: "Làm cả hai", "Dừng lúc 16:13"; `tiktok-live-soak.cjs --account 14842 --copy-session`: bộ chạy thật + cửa sổ TikTok
thật trên tiktok.com bằng bản chép phiên 14842, DB giả luôn trả "không gửi"): trang mở một lần, "đang chạy" suốt 60 phút, không cảnh báo nào (không báo nhầm "không nghe được",
không mở lại trang), không lần gửi nào. Anh nhắn 4 tin lúc 15:30 (phút 17): tới qua gói đẩy, trễ 0,7–1,0 giây, gom thành một câu hỏi sau 20 giây, ghi "không khớp" (không chứa từ khoá
thử). Bộ nhớ không tăng: cửa sổ nghe 195–255 MB, tiến trình chính ~125 MB, heap 5 MB qua 6 lần đo. **Chưa thấy tin tới sau phút 17** (không có tin nào nhắn thêm) ⇒ chưa chắc kết nối
còn nhận tin ở phút 60.

**Thử thật** (`scripts/keyword-bot/tiktok-live-check.cjs`, tắt app akaAgent, báo phiên khác dùng 14842 trước): 14:39 VN 14/12 chỉ nghe 40 giây trên tiktok.com bằng phiên 14842: cửa sổ thật + block V782 đọc được các tin của `@ke77299` (chữ, emoji) và tin của mình (chữ, ảnh), trang `ok`, không gửi gì. Chế độ gửi (`--reply-to <uid> --text … --send-real-messages`) chưa chạy.

**Chưa biết, phải thử thật (cần gửi tin):**
1. ~~Shift+Enter có xuống dòng không~~ **Đã thử 14:49 VN 14/12** (anh: "Cho gửi 1 tin"; `tiktok-live-check.cjs --reply-to … --send-real-messages`, câu "Bot thử xuống dòng⏎Dòng 2 ạ" tới `@ke77299`):
   **Shift+Enter trên TikTok web gửi luôn tin**, không xuống dòng. Block nhận ra (chữ biến khỏi ô), dừng ở "không rõ đã gửi" (`shift-enter sent`), không gõ dòng 2, không Enter thêm ⇒ khách nhận đúng 1 tin
   "Bot thử xuống dòng". Sau khi gửi, trang nghe còn nhận một gói "của mình" không có chữ, không hiện trong khung chat, không có trong lịch sử ⇒ chỉ tính tin của mình loại 7 / 8 / 1802 là nhân viên
   trả lời (`OWN_VISIBLE_TYPES`). Ảnh gửi từ web là loại 1802, nội dung `{"hack":"1"}`, phần mở rộng `a:moderation_result: "2"` (người nhận vẫn thấy, anh xác nhận ở đợt 0).
   Anh chốt 14/12 (hộp chọn): **thử dán cả đoạn, không được thì gộp một dòng**. Block: câu nhiều dòng thì dán (`page.paste`, sự kiện paste text/plain; Draft.js tự tách dòng), kiểm ô
   đủ các dòng rồi mới Enter; dán không ăn thì xoá ô (`sendKey('SelectAll')` + Backspace) rồi gõ bản gộp. **Thử thật 14:57 VN 14/12** (1 tin tới `@ke77299`, anh cho phép): máy chủ lưu
   đúng 1 tin `"Bot thử dán nhiều dòng\nDòng 2 ạ"`, giữ xuống dòng (`route.multiline = 'paste'`). **Anh xác nhận bằng ảnh phía `@ke77299`:** 14:49 chỉ có "Bot thử xuống dòng", 14:57 "Bot thử dán nhiều dòng" / "Dòng 2 ạ" hai dòng.
2. Tin chờ của người lạ (cần tài khoản lạ, anh chốt thử ở đợt 2).
3. Trọn đường trong app dev với tổ chức 1 (V782 đã apply, công tắc `tiktok_dm` = `orgs [1]` từ 16:44 VN 14/12; còn chạy app dev từ `dev_3`).

**Câu mới anh duyệt 14/12/2026** (hộp chọn, sau khi code): chỉ với tổ chức bật TikTok, câu mô tả trang "Bot trả lời khách bằng chữ và ảnh soạn sẵn khi câu hỏi khớp từ khoá. Mỗi bot dùng cho một hoặc
nhiều tài khoản Facebook, TikTok; mỗi tài khoản dùng một bot. Bot chỉ trả lời khi app đang mở.", "Mọi tài khoản Facebook, TikTok của bạn đều đã có bot.", nhãn "Facebook" / "TikTok" cạnh tên tài khoản
(tổ chức chỉ Facebook giữ nguyên câu cũ, không nhãn); câu lỗi DB `account_not_found` đổi cho cả hai kênh thành "Không tìm thấy tài khoản." (trong V782).

Thứ tự đưa lên: ~~apply V782~~ (đã apply 16:33:38 VN 14/12 giữa giờ theo anh chọn: PostgREST nạp lại quá 8 giây, 457 request 503 trong 3 giây, xem biên nhận) → mở `keyword_bot.channels.tiktok_dm` = `orgs [1]` → thử trọn đường bằng app dev → build Desktop → mở dần.
