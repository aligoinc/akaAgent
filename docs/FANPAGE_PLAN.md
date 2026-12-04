# Phương án Fanpage: tự nhắn tin qua Page, đăng một bài lên nhiều Page cùng lúc

04/12/2026. Anh yêu cầu "Fanpage: tự nhắn tin qua Page, đăng một bài lên nhiều Page cùng lúc. Nghiên cứu phương án này". **Chưa code, chưa đổi gì
trên production.** Mọi số đo dưới đây là đọc chỉ đọc trên akachat ngày 04/12/2026 (câu SQL ở mục 9).

## 1. Tóm tắt

- Cả hai việc **đã có một phần** trên Desktop: loại chiến dịch "Đăng bài fanpage" (`facebook_page_post`, từ 23/05) và "Nhắn tin khách inbox page"
  (`facebook_page_to_message`, từ 25/05). Cái khách thiếu không phải tính năng mà là cách chạy:
  - mỗi chiến dịch chỉ chạy bằng một nick, các Page / chiến dịch của cùng nick chạy **lần lượt**;
  - nhắn inbox: **một chiến dịch chỉ một Page**, mỗi tin mất **~30 giây** thao tác (tìm khách theo tên trên giao diện Business Suite), 20% lượt hỏng
    vì tìm sai / không thấy tên;
  - đăng Page: chỉ ảnh (đăng video phải dùng chế độ "giao diện", 0 khách dùng), Page của nhiều nick phải tách chiến dịch, không hẹn giờ trên Facebook;
  - hạn mức tính theo **nick**, trong khi Facebook giới hạn theo **Page**;
  - phải mở app Desktop.
- **Facebook không cho Page nhắn trước** cho người chưa từng nhắn Page. API chính thức của Meta chỉ cho Page nhắn trong **24 giờ** sau tin cuối của
  khách (7 ngày nếu người thật trả lời, cần Meta duyệt). Việc khách đang dùng nhiều nhất là **nhắn lại khách cũ** (~126 nghìn lượt / 30 ngày) và chỉ
  làm được qua hộp thư Business Suite trên trình duyệt như hiện nay. Vì vậy **không thay đường trình duyệt bằng API chính thức** cho việc này.
- Đề xuất hai đợt:
  - **Đợt 1, trên Desktop, không cần Meta duyệt:** một form chọn Page của mọi nick rồi đăng một bài lên tất cả (gần như cùng lúc, hoặc hẹn giờ trên
    Facebook để mọi Page lên đúng một giờ kể cả khi tắt máy), có video; nhắn lại khách cũ của nhiều Page trong một lần tạo, mở thẳng hội thoại theo
    mã khách thay vì tìm theo tên, chạy song song vài Page của cùng nick; hạn mức tính theo Page.
  - **Đợt 2, cần app Meta (dùng chung app của hộp thư Page trong Chat, PR ChatApi #181):** tự trả lời khách mới nhắn Page (từ khoá / AI) và nhắn riêng
    người comment bài Page, chạy trên máy chủ, không cần mở Desktop; đăng bài Page từ Web / iOS.
- 8 câu chờ anh chốt ở mục 8.

## 2. Hiện trạng

### 2.1 Đăng bài fanpage (`facebook_page_post`)

Cách chạy (workflow engine 326, block đọc từ `auto_blocks`):

- Data của chiến dịch là danh sách Page (`uid` = Page ID, chọn từ danh sách Page đã quét của nick, `contact_type = 'page'`). Mỗi Page là một data,
  chạy lần lượt, nghỉ theo "Nghỉ giữa 2 lần".
- Chế độ "API" (mặc định, 100% chiến dịch đang dùng): block `[engine] fb_page_post_api` (2878) mở `business.facebook.com/content_management`, chờ 4 giây,
  đọc mã truy cập Business (`EAAG…`) trong mã trang, đổi sang mã của Page (`GET /{page}?fields=access_token`), tải ảnh lên `/{page}/photos`
  (chưa công bố) rồi đăng `/{page}/feed`. Làm lại cả chuỗi cho **từng Page**. Chỉ nhận ảnh: form chặn video ở chế độ này (`mainMediaSelectionMode`).
- Chế độ "giao diện": đổi danh tính nick sang Page (V663, ~15 giây mỗi lần đổi), đăng như người dùng, rồi đổi về. Có video. 30 ngày: **0 chiến dịch**.
- Chọn nhiều nick: loại này cho chọn nhiều nick (`allow_multiple_accounts = true`), mặc định "dùng chung data" nên mỗi nick nhận cả danh sách Page,
  kể cả Page nó không quản lý. 90 ngày: 31/980 dòng data (13/507 chiến dịch) là Page không có trong danh sách Page của nick chạy; Facebook trả
  "missing permissions".

Số đo:

| | |
|---|---|
| Chiến dịch chạy trong 30 ngày | 219, **6 tổ chức**, 8 nick (90 ngày: 19 tổ chức; từ trước tới nay 28) |
| Ba tổ chức chiếm 98% | 813: 107 chiến dịch, 1,1 Page / chiến dịch · 2303: 90 chiến dịch, 2,4 Page · 238: 19 chiến dịch, 4,5 Page |
| Page mỗi chiến dịch | trung vị 2, tối đa 5 |
| Kết quả 30 ngày | 1.419 lượt: 94,7% thành công, 61 lỗi, 14 thất bại |
| Lỗi chính (5 ngày) | ~42 / ~45 lượt lỗi là "Facebook đang yêu cầu nhập mã xác minh" (không lấy được mã Business, phải nhập mã 2 lớp trên Business) |
| Thời gian | ~20 giây mỗi Page + nghỉ (khoảng cách hai Page liền nhau trung vị 50 giây khi nghỉ 30 giây) |

Khách tạo **mỗi bài một chiến dịch** (tổ chức 813 tạo 107 chiến dịch trong 30 ngày, gần như mỗi chiến dịch 1 Page).

### 2.2 Nhắn tin khách inbox page (`facebook_page_to_message`)

Cách chạy:

- Quét khách: "Lấy người từng nhắn tin với page" dùng cùng mã Business, gọi `/{page}/conversations` (Graph API), lưu khách vào **SQLite trên máy**
  (`page_inbox_customer`: PSID, tên, SĐT tìm trong tin, `conversationId`, thời điểm tin cuối của khách, 25 tin gần nhất). Máy chủ không có danh sách này.
- Chiến dịch: **chỉ một Page** (`extra_settings.pageInboxPageUid`, form từ chối chọn khách của hai Page), **chỉ một nick**
  (`allow_multiple_accounts = false`). Data là khách (PSID + tên).
- Gửi: workflow 327. Block 2884 mở `business.facebook.com/latest/inbox/all?asset_id=<page>`; block 2885 **gõ tên khách vào ô tìm kiếm của hộp thư**,
  chọn kết quả trùng tên, kiểm tên ở đầu hội thoại, dán tin, bấm gửi. Không dùng PSID để mở hội thoại.

Số đo:

| | |
|---|---|
| Chiến dịch chạy trong 30 ngày | 149, **19 tổ chức**, 34 nick, 45 Page |
| Kết quả 30 ngày | 125.888 lượt: 102.936 thành công (81,8%), 12.902 "không tồn tại", 5.979 thất bại, 4.071 lỗi |
| Theo mã, 3 ngày gần nhất | thành công 58,7% · FB26 "Page không gửi được tin cho người này nữa" 20,2% · FB23 không tìm thấy khách theo tên 16,0% · FB24 mở nhầm hội thoại 4,4% · FB47 Facebook đòi xác nhận danh tính Page 26 lượt |
| Thời gian | **~30 giây thao tác mỗi tin** (nghỉ 3 giây thì khoảng cách trung vị 33 giây; nghỉ 30 giây thì 62 giây) |
| Mỗi nick mỗi ngày | trung vị 412 tin, p90 958, tối đa 2.105 |
| Cài đặt khách chọn | 98/149 chiến dịch đặt giới hạn ngày 30.000 (= không giới hạn), 93/149 nghỉ 3 giây |
| Nick nhiều Page | tách mỗi Page một chiến dịch: nick 3521 có 9 Page / 23 chiến dịch, 3519: 8 / 27, 3522: 6 / 21 |

Hộp thư Page đã phải vá nhiều lần trong tháng 11 (V575, V591, V709). 376/1.525 FB23 của tổ chức 441 là khách tên chung "Người dùng Facebook",
không tìm theo tên được (V709).

### 2.3 Chạy bằng Page ở các loại khác

"Đăng bài vào group bằng Page" (V663) dùng nhiều hơn cả đăng fanpage: 30 ngày 102 chiến dịch, **33 tổ chức**, 68 Page. Tham gia group, comment
seeding, tìm data bằng Page có thêm ~10 tổ chức.

### 2.4 Page khách đang quản lý

- 1.239 Page (khác nhau trong từng tổ chức) ở 142 tổ chức; **28 tổ chức có từ 10 Page**.
- Mỗi nick: trung vị 3 Page, p90 18, tối đa 112.
- 213 Page (17%) do từ 2 nick trở lên cùng quản lý.

### 2.5 Khách hỏi gì (tin hỗ trợ 90 ngày, `message_gom`)

372 tin nhắc tới page / fanpage. Câu tiêu biểu:

- "1 lúc mình chạy cùng nhiều page được k, hay chỉ 1 page chạy xong thì page khác mới gửi được" (01/12)
- "A chỉ dùng 2 tài khoản fb thôi. Nhưng nhiều fanpage." (27/11) · "chạy nhiều page trong 1 tk… tầm 15-20 page" (27/10)
- "tức là không thể dùng 1 tài khoản facebook rồi chạy chiến dịch cho nhiều page hả" (23/09)
- "Anh đang cần đăng nhiều bài (hình & video) lên hàng loạt fanpage & có lịch đăng cho tất cả các page đó." (19/10)
- "trong page của anh có 31k khách inbox, nhưng pm chỉ cho quét được 20k" (27/10)
- "danh sách này chưa từng inbox với page thì có được không" (20/11) · "gửi tin nhắn đồng loạt theo link bằng page facebook" (20/11)
- "trên aka báo đã gửi mà a vào page check ko thấy tin nhắn" (12/11)

## 3. Facebook cho phép gì

| Việc | API chính thức (app Meta) | Hộp thư Business Suite trên trình duyệt (như hiện nay) |
|---|---|---|
| Page nhắn cho người **chưa từng** nhắn Page | Không. Chỉ quảng cáo Click-to-Messenger, hoặc trả lời riêng người comment | Không |
| Trả lời khách trong 24 giờ sau tin của khách | Được, cần quyền `pages_messaging` | Được |
| Trả lời trong 7 ngày | Được với thẻ Human Agent, **chỉ người thật**, app phải được Meta duyệt | Được |
| Nhắn lại khách cũ (quá 7 ngày) | Không, trừ **Marketing Messages** (khách phải bấm đồng ý nhận trước, lời mời chỉ gửi được trong 24 giờ; Recurring Notifications đã bỏ từ 10/02/2026) hoặc **Sponsored Messages** (trả tiền quảng cáo) | Số đo cho thấy đang gửi được (81,8% thành công, FB26 20%). Chưa thấy tài liệu chính thức của Meta về giới hạn thời gian ở hộp thư; rủi ro Page bị hạn chế (FB47) |
| Nhắn riêng người comment bài Page | Được (`/{page}/messages` với `recipient.comment_id`, mỗi comment một lần) | Làm được bằng giao diện, chưa có |
| Đăng bài, ảnh lên Page | `pages_manage_posts` (+ đọc Page), cần Meta duyệt | Được (mã Business nội bộ, như chế độ API hiện tại) |
| Đăng video / Reels | thêm `publish_video`; `/{page}/videos`, `/{page}/video_reels` | Chưa thử bằng mã Business |
| Hẹn giờ trên Facebook | `published=false` + `scheduled_publish_time`, từ 10 phút tới 30 ngày; Facebook tự đăng, máy tắt vẫn lên | Chưa thử bằng mã Business |

Nguồn: [chính sách Messenger Platform](https://developers.facebook.com/documentation/business-messaging/messenger-platform/policy),
[Human Agent](https://developers.facebook.com/docs/features-reference/human-agent),
[Marketing Messages](https://developers.facebook.com/docs/messenger-platform/marketing-messages),
[Private Replies](https://developers.facebook.com/docs/messenger-platform/discovery/private-replies),
[Pages API: đăng bài](https://developers.facebook.com/docs/pages-api/posts),
[Pages API: bắt đầu](https://developers.facebook.com/docs/pages-api/getting-started). Đọc 04/12/2026 qua kết quả tìm kiếm, chưa đọc nguyên trang.

## 4. Hai đường kỹ thuật

| | A. Trình duyệt + mã Business nội bộ (như hiện nay) | B. App Meta chính thức |
|---|---|---|
| Nơi chạy | Desktop, nick phải đăng nhập và app phải mở | Máy chủ (Fly / API Web), không cần Desktop |
| Khách phải làm | Không gì thêm (đã đăng nhập nick) | Bấm "Kết nối Page" (Facebook Login for Business) một lần mỗi nick |
| Nhắn lại khách cũ | Được | **Không** (trừ Marketing Messages có đồng ý trước, Sponsored Messages trả tiền) |
| Tự trả lời tin mới | Phải nghe hộp thư trên máy, chậm | Webhook tức thì, chuẩn |
| Đăng bài | Được; hỏng khi Facebook đòi nhập mã Business (phần lớn lỗi hiện nay) | Được, ổn định; mã Page dài hạn |
| Điều kiện | Không | Xác minh doanh nghiệp + Meta duyệt từng quyền (đang chuẩn bị cho ChatApi #181, chưa có app) |
| Rủi ro | Nick / Page của từng khách bị hạn chế (FB47) | **Một app dùng chung mọi khách**: khách spam làm Meta hạn chế app là mọi khách mất tính năng cùng lúc |

Kết luận: **nhắn lại khách cũ và đăng bài nhanh làm trên A** (đợt 1); **trả lời tự động trong 24 giờ, nhắn người comment, đăng từ Web làm trên B**
(đợt 2, sau khi có app Meta). Không chuyển việc nhắn lại khách cũ sang B, vì Meta cấm và vì rủi ro dùng chung app.

## 5. Phương án đề xuất

### 5.1 Đăng một bài lên nhiều Page (đợt 1)

1. **Chọn Page của mọi nick trong một form.** Màn chọn Page liệt kê Page của mọi nick Facebook của nhân viên, nhóm theo nick, có ô tìm. Page do nhiều nick
   cùng quản lý thì mặc định nick đầu tiên, cho đổi. Lúc lưu, form tạo **gói chiến dịch**, mỗi nick một chiến dịch chỉ chứa Page của nick đó (dùng
   `creation bundle` sẵn có, như "Đăng bài vào group" kèm chiến dịch phụ). Sửa luôn lỗi "dùng chung data" làm nick nhận Page nó không quản lý.
2. **"Cùng lúc" có hai cách, khách chọn:**
   - **Đăng ngay**: các Page của một nick đăng liền nhau, các nick chạy song song như bây giờ. Block 2878 dùng lại mã Business đã lấy trong lượt
     (trang ngầm của nick vẫn đứng ở Business sau Page đầu), bớt ~15 giây mỗi Page; thời gian còn lại chủ yếu là khoảng nghỉ khách chọn (mặc định
     đề xuất nghỉ ngẫu nhiên 10–60 giây). Ví dụ 10 Page một nick: hôm nay ~8 phút với nghỉ 30 giây, sau khi sửa ~6 phút. Đăng mọi Page trong vài giây
     làm được (cùng một mã), em không đề xuất vì cùng một bài lên nhiều Page cùng giây dễ bị Facebook coi là spam.
   - **Hẹn giờ trên Facebook**: app tạo bài hẹn giờ trên từng Page (`scheduled_publish_time`), Facebook tự đăng đúng giờ cho mọi Page, kể cả khi tắt máy.
     Kết quả ghi "Đã hẹn đăng lúc …"; app đọc lại sau giờ hẹn để ghi link bài. Giờ hẹn từ 10 phút tới 30 ngày.
3. **Video, Reels qua chế độ API**: `/{page}/videos` (tệp lớn tải theo từng phần), `/{page}/video_reels`. Bỏ chặn video ở form khi chế độ API đã chạy được.
4. **Tránh bài giống hệt trên nhiều Page**: mặc định xoay biến thể nội dung theo Page, gợi ý bật "AI viết lại mỗi lần" (đã có). Đăng cùng một nội dung
   lên nhiều Page cùng lúc dễ bị Facebook coi là spam.
5. **Hạn mức theo Page** cho `fb_post_page` (Facebook giới hạn theo Page): mặc định vài bài / Page / ngày, nick có 20 Page không bị trần chung 30 của nick.
6. **Lỗi đòi nhập mã Business**: giữ câu hiện tại (đã có mục "Kiểm tra nhập mã xác minh Fanpage"), thêm: một Page hỏng vì lý do này thì dừng các Page
   còn lại của cùng nick trong lượt (cùng một mã Business) thay vì thử từng Page.

Không làm ở đợt này: lịch đăng nhiều bài khác nhau (content calendar), nội dung riêng cho từng Page, đăng lên Instagram của Page.

Phần đổi: form Desktop (chọn Page nhiều nick, gói chiến dịch, tuỳ chọn hẹn giờ), block 2878 (chỉ dữ liệu, dùng được cho mọi bản app), hàm nhận lượt
engine cho hạn mức theo Page (migration), Desktop cần build. Web / iOS: thêm loại này vào form Web sau (đang khoá "Tạo trên app Desktop").

### 5.2 Nhắn lại khách cũ của nhiều Page (đợt 1)

1. **Mở thẳng hội thoại theo mã khách**, bỏ bước gõ tên vào ô tìm kiếm. Đã có PSID và `conversationId` từ lúc quét. Business Suite có đường dẫn mở một
   hội thoại theo mã (`…/inbox/all?asset_id=<page>&selected_item_id=<PSID>`) — **cần thử thật** (T1 ở mục 7). Nếu được: bỏ phần lớn FB23 / FB24
   (20% lượt hỏng hôm nay), không còn lỗi khách tên chung "Người dùng Facebook", và bớt phần lớn ~30 giây thao tác mỗi tin (đo ở T1).
2. **Một lần tạo cho nhiều Page.** Form cho chọn khách của nhiều Page (hôm nay báo lỗi "chỉ chọn khách của cùng một Page"), lúc lưu tạo gói chiến dịch
   mỗi Page một chiến dịch, cùng nội dung. Không đổi cấu trúc dữ liệu (mỗi chiến dịch vẫn một Page).
3. **Chạy song song các Page của cùng nick**, tối đa N Page một lúc (đề xuất 3). Mỗi Page một cửa sổ ngầm riêng của nick (cùng phiên đăng nhập), mỗi Page
   giữ nhịp riêng nên tốc độ từng Page không tăng, tổng tốc độ tăng theo số Page. Cần: lượt chạy engine theo Page (mở rộng "làn chạy cùng lúc" V670:
   làn = Page thay vì loại chiến dịch) và bộ chạy Desktop mở cửa sổ ngầm theo làn. Phần lớn nhất của đợt 1.
4. **Hạn mức theo Page** cho `fb_message_page_inbox_customer`, mặc định có nghỉ tối thiểu (hôm nay 93/149 chiến dịch nghỉ 3 giây, không giới hạn ngày).
5. **Ghi tuổi hội thoại vào kết quả** (thời điểm tin cuối của khách, đã có trên máy) để đo FB26 theo tuổi hội thoại; có số thì mới quyết có lọc khách quá
   cũ trước khi gửi không.
6. **Quét nhiều hơn 20.000 khách** một Page (khách hỏi 27/10): trần do app đặt (`PAGE_INBOX_MAX_CUSTOMERS` = 20.000, mặc định 5.000 ở
   [pageInboxScan.ts](../src/shared/pageInboxScan.ts)), không phải Facebook; xem lại ở bước sau cùng trần 10.000 dòng data một chiến dịch.

Không làm được: nhắn cho người chưa từng nhắn Page (theo link, UID, SĐT). Câu trả lời cho khách: dùng "Nhắn tin theo UID" bằng nick cá nhân, hoặc quảng
cáo Click-to-Messenger.

### 5.3 Tự trả lời và nhắn người comment (đợt 2, cần app Meta)

Dựng trên phần hộp thư Page của Chat (ChatApi #181, akaAgent #743 V596, WebApp #273, chưa merge, chưa có app Meta):

1. **Tự trả lời tin mới của khách** theo từ khoá / AI, dùng lại cơ chế bot từ khoá của Chat Web, gửi bằng Send API trong 24 giờ. Chạy trên máy chủ.
2. **Nhắn riêng người comment bài Page** (private reply), theo từ khoá trong comment (kiểu "còn hàng không", "giá"), mỗi comment một lần. Nhận comment qua
   webhook `feed` của Page.
3. **Đăng bài Page từ Web / iOS** bằng quyền `pages_manage_posts` (+ `publish_video`), không cần Desktop, có hẹn giờ trên Facebook.

Cần thêm quyền vào app Meta và qua duyệt của Meta: `pages_show_list`, `pages_messaging`, `pages_manage_metadata`, `pages_read_engagement`,
`pages_manage_posts`, `publish_video` (danh sách chính xác đối chiếu lại tài liệu duyệt quyền lúc nộp). Tự trả lời bằng máy không được dùng thẻ Human Agent.

## 6. Thứ tự đề xuất

1. Thử thật T1–T5 (mục 7) trên tài khoản thử, chưa đổi gì cho khách.
2. Đợt 1a: đăng nhiều Page (5.1) — phần lớn ở form + block, ít rủi ro.
3. Đợt 1b: nhắn inbox mở thẳng hội thoại (5.2.1) — chỉ dữ liệu (block 2885), lợi ngay cho 19 tổ chức đang dùng.
4. Đợt 1c: nhiều Page một lần tạo + chạy song song + hạn mức theo Page (5.2.2–5.2.4) — cần migration engine + build Desktop.
5. Đợt 2 (5.3) sau khi có app Meta và qua duyệt.

## 7. Cần thử thật trước khi code (tài khoản thử, anh cho phép)

| | Thử gì | Quyết định gì |
|---|---|---|
| T1 | Mở hội thoại Business Suite bằng `selected_item_id` = PSID (và bằng `conversationId`); có đánh dấu "đã xem" không; tốc độ | Mục 5.2.1 làm được không |
| T2 | Mã Business nội bộ đăng video (`/videos`, `/video_reels`) | Mục 5.1.3 |
| T3 | Mã Business nội bộ hẹn giờ (`scheduled_publish_time`), sửa / huỷ bài đã hẹn | Mục 5.1.2 cách "Hẹn giờ" |
| T4 | 3 cửa sổ ngầm cùng nick mở hộp thư 3 Page, gửi xen kẽ 30 phút: có bị đăng xuất / FB47 không | Mục 5.2.3, chọn N |
| T5 | Gửi qua hộp thư cho khách nhắn cách đây 8 ngày, 40 ngày, hơn 1 năm | Biết FB26 có phải do tuổi hội thoại không |

## 8. Câu chờ anh chốt

1. **Phạm vi đợt 1**: làm trên Desktop bằng đường trình duyệt như đề xuất, app Meta để đợt 2? (đề xuất: có)
2. **Đăng nhiều Page**: một form chọn Page của mọi nick rồi tách thành gói chiến dịch mỗi nick một chiến dịch? (đề xuất: có; cách khác là loại chiến dịch
   mới chạy nhiều nick trong một chiến dịch, sửa sâu hơn ở engine)
3. **"Cùng lúc"**: làm cả "Đăng ngay" (liền nhau, nghỉ ngẫu nhiên 10–60 giây) và "Hẹn giờ trên Facebook"? Mặc định cái nào? (đề xuất: cả hai, mặc định
   "Đăng ngay")
4. **Nội dung trên nhiều Page**: bật sẵn xoay biến thể theo Page để không giống hệt? (đề xuất: có)
5. **Hạn mức**: chuyển hai thao tác Fanpage sang tính theo Page, mặc định bao nhiêu? (đề xuất: theo Page; con số chốt sau T4)
6. **Nhắn inbox nhiều Page**: chạy song song tối đa mấy Page một nick? (đề xuất: 3, chốt sau T4)
7. **Mục "Fanpage" riêng trên menu** (danh sách Page của mọi nick, đăng bài, nhắn lại khách, sau này hộp thư) hay giữ trong "Thêm chiến dịch"?
   (đề xuất: giữ trong "Thêm chiến dịch" ở đợt 1, làm mục riêng khi có đợt 2)
8. **Đợt 2**: dùng chung app Meta với hộp thư Page của Chat (#181) và xin thêm quyền đăng bài / nhắn tin? (đề xuất: có, một app, một lần duyệt)

## 9. Cách đo lại (chỉ đọc)

- Chiến dịch, tổ chức: `auto_campaigns` theo `action_id in ('facebook_page_post','facebook_page_to_message')`, `last_run_at`.
- Kết quả: lấy id chiến dịch trước (CTE materialized) rồi `cross join lateral` `auto_campaign_details` theo `campaign_id = c.id` (đừng viết
  `campaign_id + 0`, mất chỉ mục, câu quét cả bảng).
- Mã lỗi: `auto_engine_outcomes` theo `created_at` (chỉ mục), tối đa vài ngày mỗi câu, ghép `auto_error.error_code`.
- Thời gian mỗi tin: khoảng cách giữa hai dòng kết quả liền nhau của cùng chiến dịch (`lag(created_at)`), nhóm theo `actionLimits.sleepBetweenActions`.
- Page của nick: `auto_account_contacts` `contact_type = 'page'`, `is_delete = false`.
- Tin hỗ trợ: `message_gom.question_content` theo `created_at` 90 ngày, lọc regex page / fanpage.
