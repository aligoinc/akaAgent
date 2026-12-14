# Bot sự kiện TikTok: tự trả lời comment mới (phương án bản 2)

> Anh yêu cầu 14/12/2026: "Tiktok - Chatbot sự kiện. Tự động phản hồi comment khi có comment mới".
> Chưa code, chưa có migration. Đọc code `dev_3` `cd3d9b96` ngày 14/12/2026.
>
> **Anh chốt 14/12/2026 (hộp chọn):** **chung trang Bot sự kiện với Zalo, riêng dữ liệu** (đổi từ "trang riêng" cùng
> ngày, mục 4); trả lời theo
> **quy tắc từ khoá + câu chung**; **không nhắn riêng** đợt này; **đo thật bằng 14842 trước khi code** (đọc + một trả lời
> thật); comment đến lúc app tắt thì **trả lời bù trong 24 giờ**; giới hạn **giống hệt Bot sự kiện Zalo** (không trần theo
> giờ / ngày). Chi tiết mục 8. Còn chờ: câu 8 (sau khi đo), đo thật (mục 6 bước 1), câu cho khách lúc code.
>
> Nhãn nguồn như phương án Comment seeding: **[thử]** em mở trang thấy; **[đã đo]** đo ở đợt 0 Comment seeding
> ([TIKTOK_COMMENT_SEEDING_PLAN.md](TIKTOK_COMMENT_SEEDING_PLAN.md) mục 3.5); **[ngoài]** nguồn ngoài, chưa kiểm.

## 0. Yêu cầu, em hiểu như sau

Khách bật bot cho một tài khoản TikTok của mình. Khi **video của chính tài khoản đó** có comment mới của người khác, bot
tự **trả lời ngay dưới comment đó** (trả lời công khai, hiện thành nhánh trả lời của comment) bằng nội dung khách soạn
sẵn. Bot chạy trong app Desktop (TikTok không có cách nào khác ngoài trình duyệt đã đăng nhập, trừ API doanh nghiệp ở
mục 1.4), không dùng hạn mức chiến dịch, không ảnh hưởng chiến dịch đang chạy (như Bot sự kiện Zalo).

## 1. Biết video của mình có comment mới bằng cách nào

TikTok web không có API cho bên ngoài; mọi lệnh mạng của trang được ký (`X-Bogus`, `msToken`) nên app chỉ **đọc phản
hồi trang tự gọi** hoặc đọc DOM [đã đo]. Bốn nguồn:

| | Nguồn | Được | Chưa biết / mất |
|---|---|---|---|
| A | **TikTok Studio → Bình luận** (`tiktok.com/tiktokstudio/comment`) | Một trang gom comment của **mọi video** của tài khoản, mới nhất trước; có lọc **"Chưa trả lời" / "Đã trả lời"**, lọc người theo dõi / không, lọc ngày; trả lời / thả tim / xoá ngay tại trang [ngoài: Metricool]. Đường dẫn có thật: mở khi chưa đăng nhập thì TikTok chuyển sang trang đăng nhập với `enter_from=tiktokstudio` [thử 14/12] | Tên API trang tự gọi, có đủ mã comment (`cid`), mã video, UID người comment không; trả lời tại Studio có ra cùng `comment.status` như trang video không |
| B | **Hộp hoạt động** (chuông → mục Bình luận) | Nhẹ, có sẵn trên mọi trang | TikTok gộp thông báo ("A và 5 người khác…"), người dùng tắt được thông báo comment, mở hộp là đánh dấu đã đọc trên điện thoại của khách |
| C | **Mở từng video của mình**, đọc `/api/comment/list/` như Comment seeding | Đã chạy được trong app: comment có `cid`, `create_time`, `user.uid` / `unique_id` / `nickname`, `text`, `reply_comment_total`, `status` [đã đo] | Nặng: mỗi video một lần mở; chỉ xét được K video mới nhất |
| D | **API chính thức TikTok for Business** (tài khoản Doanh nghiệp, OAuth): đọc comment và trả lời comment trên video của chính doanh nghiệp [ngoài: thư viện cộng đồng, Windsor.ai, Wati] | Chạy ở máy chủ, không cần app mở, không đi qua trình duyệt nên **có thể tránh được việc comment bị ẩn** (mục 3) | Chỉ tài khoản Doanh nghiệp; akaBiz phải đăng ký ứng dụng với TikTok và được duyệt quyền comment; đường hoàn toàn mới (OAuth, token, máy chủ); chưa rõ có webhook comment mới không |

**Đề xuất:** A làm nguồn chính (một trang, có sẵn trạng thái "chưa trả lời" nên tự né comment nhân viên đã trả lời tay),
C làm dự phòng khi Studio không mở được (tài khoản chưa vào được Studio, Studio đổi giao diện). D để anh cân nhắc riêng
vì là một dự án khác hẳn (mục 8, câu 1). Cả A và C phải đo thật trước khi code (mục 6, bước 1).

### 1.1 Đo thật 14/12/2026 (tài khoản 14842 = `@kjuenn`, cửa sổ Electron 33 với phiên của app, UA thật, chỉ đọc)

- **Studio Bình luận mở được trong Electron với phiên của app** (không bị chặn, không captcha). Trang ghi "Tất cả bình
  luận", lọc "Được đăng bởi tất cả", "Số lượng follower", "Ngày bình luận"; tài khoản thử chưa có comment nào ("Chưa có
  bình luận nào"; tài khoản trống, 0 video).
- Trang tự gọi **`POST /tiktokstudio/api/web/commentsV2`** (ký `msToken` / `X-Bogus` / `_signature`), thân
  `{"count":"20","query":{"searchConditions":[],"filterConditions":[],"sortOrders":[{"fieldName":"create_time","order":2}]},"dateRange":{"startDate":…,"endDate":…}}`
  (mặc định 30 ngày, mới nhất trước), trả `{"hasMore","comments":[],"cursor"}` ⇒ đọc phản hồi này bằng
  `webContents.debugger` (`Network.getResponseBody`) được. Khuôn một comment (mã, video, người, "đã trả lời") chưa thấy vì
  chưa có comment: đo lại khi có.
- `GET /tiktokstudio/api/web/user` trả `userId` (UID TikTok của chính tài khoản) ⇒ dùng để bỏ comment của chính mình.
- Tài khoản không trống như ghi chú cũ: 3 bài (1 công khai từ 05/01/2026 có 1 comment của người lạ, 2 bài "Chỉ mình tôi").
  Trang Studio Bình luận mặc định chỉ lấy **30 ngày** nên không hiện comment tháng 1 ⇒ bộ chạy đặt `dateRange` theo mốc
  của nó (trả lời bù 24 giờ thì 2 ngày là đủ).
- Danh sách bài của chính mình: Studio "Bài đăng" gọi `POST /tiktok/creator/manage/item_list/v1/` (có `item_id`, quyền
  riêng tư, số comment); trang tài khoản gọi `GET /api/post/item_list/`.
- Trang video của chính mình, mở khung comment: `/api/comment/list/` trả mỗi comment `cid`, `aweme_id`, `text`,
  `create_time`, `status` / `update_reason` (`1` / `pass`), `user.uid` / `unique_id` / `nickname`, `reply_comment_total`,
  `reply_id`, `reply_to_reply_id`, `is_author_digged`, `label_list` ⇒ đủ để biết "chủ video đã trả lời chưa" nếu đọc cả
  nhánh trả lời (`reply_comment`), chưa đo.
- 14:11 VN 14/12 em đăng một video thử công khai 7 giây không tiếng "Chúc một ngày vui" lên `@kjuenn` qua Studio trong
  Electron (theo yêu cầu "bạn làm giúp tôi luôn đi"; mã `7719053736311672082`), đăng được, hiện "Mọi người".
- Anh comment vào video đó hai lần (14:2x và 14:3x VN, bằng tài khoản khác): **chủ video (`@kjuenn`, cả trang video lẫn
  Studio Bình luận) và người lạ (Electron chưa đăng nhập) đều không thấy**, `commentCount` 0, trong khi video công khai,
  bật comment (`itemCommentStatus` 0), không xét duyệt (`status` 102, `in_review` false, như video cũ có comment hiện),
  có 7–11 lượt xem ⇒ TikTok giữ comment (như mục 3.5 Comment seeding). Chưa tách được do tài khoản / thiết bị anh dùng
  hay do video mới đăng từ Electron. Anh xoá video thử lúc ~15:50 VN.
- **Sự cố 15:39 VN:** script xoá video thử của em bấm nhầm nút "..." của hàng cuối bảng Studio và xoá bài riêng tư
  "Nhất tiếu giang hồ - remix" (`7204438047394499867`); TikTok cho khôi phục 30 ngày, anh tự khôi phục. Bài học cho block:
  thao tác có hậu quả trên bảng Studio phải chặn ở tầng mạng (CDP `Fetch.requestPaused`: lệnh `/tiktok/post/edit/v1/`
  mang đúng `aweme_id` mới cho đi), không dựa vào tìm hàng trong DOM (hàng không có `button`, khung chứa tiêu đề rồi
  lên một bậc là cả bảng). Lệnh xoá bài của Studio: `POST /tiktok/post/edit/v1/` thân
  `{"aweme_id":…,"scene":1,"delete":{"delete_type":1}}`.
- **16:03 VN: `@ke77299` (chưa gắn SĐT) comment "Video nhìn chill quá" vào video 05/01 của `@kjuenn` từ trình duyệt của app
  Claude** (anh đăng nhập, em gõ bằng bàn phím giả lập, bấm nút gửi): publish `status_code 0`, `comment.status: 2` ⇒ bị giữ.
  **Chủ video không thấy comment bị giữ** (trang video và Studio Bình luận của `@kjuenn` đều không có) ⇒ bot không bao giờ
  thấy những comment này, cũng không trả lời được; không cần xử lý riêng.
- **16:04 VN: `@kjuenn` (14842) comment "Cảm ơn mọi người đã xem nhé" trên chính video 05/01 từ cửa sổ Electron với phiên
  của app** (UA thật của Electron, `focus()` + `webContents.insertText`, bấm Đăng bằng `click()` giả lập): publish
  `status_code 0`, **`comment.status: 7`** (giá trị mới); ~20 giây sau `/api/comment/list/` trả `status: 1`,
  `update_reason: "pass"`, nhãn "Tác giả", **cửa sổ chưa đăng nhập thấy** (tổng comment 1 → 2). ⇒ Khác hẳn comment vào video
  của người khác (luôn `status: 2` từ Electron, mục 3.5 Comment seeding): **chủ video comment trên video của mình từ app
  không bị giữ**. Bộ chạy coi `status` 7 là "đang xét", đọc lại danh sách sau 20–60 giây để chốt (1 công khai, 2 bị giữ).
- **Thử khô block trả lời trên TikTok thật (16:4x VN 14/12, phiên 14842, cửa sổ ẩn offscreen như bộ chạy; chặn trước bước bấm Đăng, không
  gửi gì, CDP không thấy lệnh publish nào)**: tìm đúng comment theo mã trong `/api/comment/list/` khớp dòng DOM, bấm "Trả lời" được. Lần
  đầu hỏng `no_editor`: ô trả lời thật là `[data-e2e="comment-reply-input"]` (chữ ở `comment-reply-text`), nằm trong khối
  `DivCommentObjectWrapper` của comment (khối chỉ có 1 comment cấp 1), **ngoài** khối có nút Trả lời; nút gửi là
  `button[data-e2e="comment-reply-post"]` (aria "Đăng", khoá tới khi có chữ), không phải `comment-post`. Đã sửa block (`reply-focus` /
  `reply-read`) và trang giả của bài kiểm theo cấu trúc này; lần thử khô thứ hai gõ đúng chữ, nút gửi bật.
- **Trả lời thật 16:16 VN 14/12** (anh: "Trả lời \"qq gì đây\""; block V789 từ nhánh, cửa sổ ẩn offscreen, bản sao phiên 14842 vì app dev của
  phiên khác đang giữ userData): block chạy trọn 7 giây (`opened > panel:ok > find:clicked > focus:ok > post:clicked`), lệnh
  `/api/comment/publish/` mang `reply_id` = mã comment, `reply_to_reply_id` = 0 (chốt chặn cho đi đúng), TikTok trả `status_code 0`,
  `cid` 7719086021962875655, **`comment.status: 2`**. Chủ video thấy đúng 1 câu trả lời (không đăng trùng); **người lạ (Electron chưa đăng
  nhập) sau 8 phút vẫn không thấy** (comment gốc `reply_comment_total` 0, tổng 2) ⇒ câu trả lời bị TikTok giữ, như comment vào video người
  khác của Comment seeding. Khác comment cấp 1 của chủ video lúc 16:04 (status 7 rồi 1, công khai). Chưa tách được: TikTok giữ mọi câu trả
  lời từ cửa sổ Electron này, hay giữ vì trả lời người lạ / nội dung. Câu trả lời thử còn trên video (chỉ người đăng thấy).
- Chưa thử đúng lệnh **trả lời** bằng comment của tài khoản anh (để sau) (`reply_id` ≠ 0) vì chưa có comment công khai nào của người khác ngoài comment tháng 1 của
  người lạ; comment chủ video ở trên là phép thử gần nhất.

## 2. Trả lời một comment

Trên trang video [đã đo phần comment, phần trả lời chưa thử]:

1. Mở khung comment (block `[engine] tiktok_comment_open` đã có: bấm nút trong `[aria-label^="Đọc hoặc viết bình luận"]`).
2. Tìm comment theo `cid` (danh sách chỉ tải thêm khi cuộn **khung chứa danh sách**, không phải cửa sổ [đã đo]); comment
   quá cũ / nằm sâu thì cuộn tối đa N trang rồi báo "không thấy".
3. Bấm "Trả lời" dưới comment đó → ô nhập Draft.js mở ngay dưới comment, có sẵn `@tên` người được trả lời [ngoài].
4. Gõ như block comment đã chạy: `focus()` ô nhập rồi `page.insertText` (không `page.type` / `execCommand`, làm sập khung
   [đã đo]); nội dung nối thành một dòng vì Enter là gửi [đã đo].
5. Bấm Đăng, đọc phản hồi `/api/comment/publish/` của trang: `status_code 0` + `comment.cid` là đã gửi; lệnh trả lời mang
   thêm `reply_id` = `cid` comment gốc [ngoài]. Đọc `comment.status`: 1 công khai, 2 chỉ người đăng thấy [đã đo].
6. Ghi "sắp gửi" ở DB trước cú bấm Đăng (như chiến dịch TikTok): không rõ đã gửi thì **không gửi lại**.

Ở nguồn A có thể trả lời ngay tại Studio (không mở video), nhanh hơn; chọn A hay trang video cho bước gửi sau khi đo.

## 3. Rủi ro lớn nhất: trả lời có thể bị TikTok ẩn

Đợt 0 Comment seeding: **mọi comment đăng từ cửa sổ Electron của app đều ra `status: 2` ("Shark"), người khác không
thấy**, kể cả anh gõ tay trong cửa sổ đó và kể cả khi cửa sổ khai như Chrome; cùng tài khoản gõ tay trên Chrome thường
thì công khai [đã đo, mục 3.5]. Chưa sửa (anh để xử lý sau cùng).

Nếu trả lời cũng bị ẩn thì **chính người comment cũng không thấy câu trả lời**: bot vô dụng mà khách không biết. Chưa
biết TikTok có xử lý khác khi **chủ video trả lời comment trên video của mình** không. ⇒ Phải thử một trả lời thật bằng
tài khoản thử 14842 **trước khi code** (mục 6, bước 1). Kết quả xấu thì có hai đường: chờ phần "comment bị ẩn" được
giải, hoặc đi API doanh nghiệp (nguồn D).

**Đo 14/12 (mục 1.1): comment cấp 1 của chủ video trên video của mình từ Electron thì công khai, nhưng câu TRẢ LỜI thật đầu tiên
(16:16) bị giữ (`status` 2, người lạ không thấy sau 8 phút).** ⇒ Rủi ro này còn nguyên: bot chạy được nhưng câu trả lời có thể không ai
thấy; bot đếm và tự tạm dừng sau 3 lần liền (6 giờ, anh chốt 14/12). Anh chốt 14/12: không tách nguyên nhân riêng; đây là cùng vấn đề "comment bị ẩn" của Comment seeding (để xử lý sau cùng), sửa ở đó thì bot hưởng theo.

Bộ chạy luôn đọc `comment.status` của câu trả lời và ghi vào nhật ký; `status: 2` ghi rõ "TikTok ẩn câu trả lời"; `7` là
đang xét: block đọc lại trong cùng lượt (~30 giây, tối đa 2 lần) rồi mới báo DB (V790, hợp đồng mục 7).

## 4. Đặt tính năng ở đâu

| | Chỗ | Được | Mất |
|---|---|---|---|
| 1 | **Bot sự kiện** (trang Web `/automation/event-bot`, Desktop nhúng): thêm sự kiện "Comment mới trên video TikTok" | Đúng tên anh gọi; dùng lại bảng quy tắc / việc / loại trừ / nhật ký / báo cáo và vòng nhận việc - báo kết quả của V672 | V672 viết cứng Zalo ở mọi hàm (`flatform_type = 'zalo'`, `runsOn`, danh sách tài khoản, cột `zalo_msg_id`, loại trừ theo UID Zalo): phải vá ~8 hàm có sẵn + trang Web; trang Web nhúng không mở được với tổ chức không có gói Zalo / SMS (CLAUDE.md "Trang Web nhúng Desktop…") |
| 2 | **Bot từ khoá** (trang trong app Desktop, bảng `auto_keyword_bot*` đã thiết kế nhiều kênh) thêm kênh "comment TikTok" | Đã có so khớp từ khoá, ô thử, cửa sổ ẩn theo tài khoản, bộ chứng cứ lỗi | Phiên khác **đang làm "Bot từ khoá: tin nhắn TikTok"** cùng các file này; Bot từ khoá là trả lời tin nhắn chứ không phải trả lời công khai |
| 3 | **Trang riêng trong app Desktop**, menu dưới "Bot sự kiện": "Bot comment TikTok" | Không đụng code Zalo / Messenger / phiên kia; chỉ Desktop như mọi tính năng TikTok; bảng mới nhỏ | Thêm một trang, một bộ bảng |

**Anh chốt 14/12: chung trang, riêng dữ liệu** (lúc đầu chọn trang riêng "Bot sự kiện TikTok", cùng ngày đổi sang
chung trang với Zalo, hỏi lại qua hộp chọn):
- **Trang:** trang Bot sự kiện hiện có (Web `/automation/event-bot`, Desktop nhúng `?embed=desktop`) thêm tài khoản
  TikTok vào cột tài khoản (chỉ khi tổ chức bật `tiktok.campaigns`). Chọn tài khoản TikTok thì hiện thẻ "Comment mới trên
  video" (quy tắc từ khoá + câu chung); dải trạng thái, "Nhật ký và báo cáo", "Dừng bot ngay", tab "Loại trừ" dùng chung
  bố cục. Code ở akaAgentWebApp (`apps/web/src/features/eventBot/`, `packages/control-api/src/eventBot.ts`, API
  `apps/api/src/modules/event-bot/`), PR vào `dev_1`, phải deploy Web.
- **Dữ liệu riêng:** bảng `auto_tiktok_event_bot_settings` / `_rules` / `_jobs` / `_exclusions` cùng hình dạng V672 và
  RPC trang riêng `aka_agent_control_tiktok_event_bot` (API Web chọn hàm theo loại tài khoản, danh sách tài khoản ghép
  hai nguồn); **không sửa hàm nào của V672** (bot Zalo bật cho mọi
  tổ chức từ 27/11). Nơi chạy gửi danh sách comment mới lên (như RPC `birthdays` của sinh nhật: máy đọc nguồn, DB quyết
  định), DB khớp quy tắc, tạo việc với khoá chống trùng `tiktok_comment:<tài khoản>:<cid>`, người nhận = UID TikTok
  người comment, nguồn = `<mã video>:<cid>`; nhận việc / báo kết quả như V672, mã kết quả TikTok ở mục 5.4.
- **Nơi chạy:** app Desktop, bộ chạy mới `src/main/services/tiktokCommentBot/`, không sửa `eventBotRuntime.ts` /
  `eventBotHost.ts` của Zalo, không sửa file Bot từ khoá. Trang ghi trạng thái app Desktop như tài khoản Zalo QR
  (`runsOn = 'desktop'`).
- **Giới hạn đã biết:** trang Web nhúng không mở được với tổ chức không có gói Zalo / SMS (CLAUDE.md "Trang Web nhúng
  Desktop…"). Hôm nay TikTok chỉ bật cho tổ chức 1 (có Zalo) nên chưa vướng; mở TikTok cho khách không có gói Zalo thì
  phải sửa phần đăng nhập trang nhúng trước.

## 5. Luồng chạy (theo đề xuất)

### 5.1 Trên máy (app Desktop)

- Mỗi tài khoản TikTok bật bot có **một cửa sổ ẩn** (cùng phân vùng `persist:account_<id>` với tab Trình duyệt, tắt
  tiếng, không nhận focus), như cửa sổ nghe của Bot từ khoá Facebook. Chỉ mở khi: công tắc hệ thống bật, bot bật, có
  quy tắc bật, tài khoản đang "đã đăng nhập", không bị chặn captcha. Mở lần lượt, cách nhau vài giây.
- **Hỏi 3 phút một lần** (không nghe liên tục: TikTok gọi `/api/comment/list/` dồn dập là dấu hiệu bot): tải lại trang
  Studio Bình luận (lọc "Chưa trả lời"), đọc phản hồi API của trang (mục 1, A), lấy comment có thời điểm sau mốc.
- **Mốc**: lần đầu bật bot chỉ lấy mốc, không trả lời comment trước lúc bật. App tắt / máy ngủ rồi mở lại: trả lời bù
  comment trong 24 giờ qua mà chưa được trả lời.
- Gửi danh sách comment mới lên DB; DB trả việc; máy trả lời lần lượt từng câu (mục 2), báo kết quả.
- **Nhịp (anh chốt 14/12: giống hệt Bot sự kiện Zalo):** mỗi tài khoản một câu một lúc; mỗi việc chờ ngẫu nhiên sau lúc
  phát hiện (mặc định 20–60 giây, khách chỉnh); cùng một người cách nhau 12 giờ; nghỉ tối thiểu 30 giây giữa hai câu của
  cùng tài khoản; **không trần theo giờ / ngày**, không dùng hạn mức chiến dịch. Mở app sau thời gian dài có thể dồn nhiều
  câu (trả lời bù 24 giờ): đi lần lượt theo nhịp trên.
- Cửa sổ gặp captcha / trang xác minh / đăng xuất: đóng cửa sổ, tạm dừng bot của tài khoản, báo khách (câu ở 5.5).

### 5.2 Comment nào được trả lời

Bỏ qua (ghi `skipped` + lý do, không gửi):
- comment của chính tài khoản; comment đã có trả lời của chủ video (nhân viên trả lời tay);
- người comment nằm trong danh sách loại trừ (theo `@username` / UID TikTok);
- comment quá **24 giờ** (anh chốt 14/12: comment đến lúc app tắt / máy ngủ thì mở lại trả lời bù trong 24 giờ);
- cùng một người đã được bot trả lời trong N phút (khoảng cách tối thiểu, mặc định 720 phút như tag của Bot sự kiện Zalo);
- comment không khớp quy tắc từ khoá nào và câu chung đang tắt.

**Chọn câu trả lời** (anh chốt 14/12 "cả hai"): danh sách quy tắc từ khoá xét theo thứ tự, quy tắc đầu tiên khớp thì dùng
nội dung của nó; không khớp quy tắc nào thì dùng **câu chung** (có công tắc riêng). Không đặt quy tắc nào = trả lời mọi
comment; tắt câu chung = chỉ trả lời theo từ khoá. So khớp như Bot từ khoá (chứa / không chứa, một trong / tất cả các từ,
khớp nguyên từ, bỏ dấu tiếng Việt); chép phần thuần `src/shared/keywordBot.ts` sang file mới, không sửa file đó.

Trả lời trả lời (cấp 2: khách trả lời vào câu trả lời của bot) đề xuất **không** trả lời, tránh hai bên nói chuyện vòng.

### 5.3 Nội dung

Như Bot sự kiện: nhiều mẫu (ghép `|`), spin `{a|b}`, biến `#{FULL_NAME}` (tên hiển thị TikTok của người comment). Một
dòng, tối đa 2.200 ký tự (trần TikTok [đã đo]); trang chặn xuống dòng. Không có ảnh (TikTok web không cho comment ảnh
[đã đo]).

### 5.4 Kết quả và tạm dừng (dự kiến, mã theo bảng TT của Comment seeding)

| Tình huống | Việc | Bot |
|---|---|---|
| `status_code 0`, có `cid`, `status: 1` | `sent` | |
| `status_code 0`, `status: 2` | `sent` + ghi "TikTok ẩn câu trả lời" | Đếm; N lần liền (mục 8) thì tạm dừng |
| Không thấy comment để trả lời (đã bị xoá / ẩn) | `skipped` | |
| TikTok báo bị hạn chế comment (TT06) | `failed` | Tạm dừng tới ngày TikTok ghi, không ghi thì 24 giờ |
| Captcha / xác minh (TT01) | việc giữ `pending` | Tạm dừng tới khi khách xác minh xong trong tab Trình duyệt |
| Đã bấm Đăng mà không rõ kết quả | `unknown` | Không gửi lại |

Không đọc / ghi hạn mức, khoá thao tác, `auto_campaign_details`, `auto_engine_leases` (như Bot sự kiện Zalo).

### 5.5 Câu cho khách

Viết ở lúc code, anh duyệt từng câu qua hộp chọn (dải trạng thái, lý do bỏ qua, lý do tạm dừng, câu "TikTok ẩn câu trả
lời", câu captcha).

## 6. Các bước

1. **Đo thật (trước khi code, cần anh cho phép, tài khoản thử 14842, video tắt tiếng):**
   - chỉ đọc: Studio Bình luận (API trang gọi, trường có được, lọc "Chưa trả lời"), hộp hoạt động, `/api/comment/list/`
     của một video của 14842; mở trong cửa sổ Electron của app (UA thật), đọc phản hồi bằng `webContents.debugger`;
   - **một trả lời thật**: cần 14842 có ít nhất một video và một comment từ tài khoản khác (anh comment bằng điện thoại /
     tài khoản khác); bot trả lời từ cửa sổ Electron; xem `comment.status` và tài khoản kia có thấy câu trả lời không.
   - Kết quả ghi vào file này; trả lời bị ẩn thì dừng lại hỏi anh trước khi code.
2. DB: migration (số lấy ngay trước khi apply, kiểm sổ akachat và mọi nhánh; V780 / V781 đã có người giữ). Có thêm cột /
   sửa CHECK nên PostgREST nạp lại schema ⇒ apply ngoài giờ làm việc, khi anh bảo.
3. Block `[bot] tiktok_comment_*` ở DB (đọc Studio, mở comment theo `cid`, gõ trả lời, bấm Đăng) theo khuôn block TikTok
   đã có; element mới ở `auto_elements`.
4. Bộ chạy Desktop `src/main/services/tiktokCommentBot/` (file mới, không sửa file của Bot từ khoá / phiên tin nhắn
   TikTok); IPC. Trang: thêm tài khoản TikTok vào trang Bot sự kiện ở akaAgentWebApp (mục 4), PR vào `dev_1`.
5. Kiểm: bài giả lập (TikTok giả có comment mới / xoá / trả lời tay / captcha / mất mạng / app tắt giữa lúc bấm), rồi
   chạy thật bằng 14842 trong app dev.

## 7. Request và tải

- Mỗi tài khoản bật bot: một cửa sổ ẩn, một lần tải trang Studio mỗi 3 phút (~480 lần / ngày nếu app mở cả ngày), một
  RPC gửi comment mới mỗi lần có comment, một nhận việc / báo kết quả mỗi câu trả lời.
- Tài khoản không bật bot: 0. Tổ chức không bật `tiktok.campaigns`: 0.

## 8. Câu đã chốt, câu còn chờ

Anh chốt 14/12/2026 (hộp chọn):

| # | Câu | Anh chốt |
|---|---|---|
| 1 | Trình duyệt trong app (A/C) hay API doanh nghiệp TikTok (D) | Trình duyệt trong app (anh không chọn D; D chỉ nhắc lại nếu đo ra trả lời bị ẩn) |
| 2 | Nằm ở đâu, chung hay riêng với Zalo | **Chung trang Bot sự kiện, riêng dữ liệu** (lúc đầu chọn trang riêng, đổi cùng ngày) |
| 3 | Trả lời comment nào | **Cả hai**: quy tắc từ khoá trước, không khớp thì câu chung (công tắc riêng) |
| 4 | Nhắn riêng cho người comment | **Không**, đợt này |
| 5 | Đo thật bằng 14842 trước khi code (đọc + một trả lời thật vào comment trên video của chính 14842, tắt tiếng) | **Có, đo trước** |
| 6 | Comment đến lúc app tắt / máy ngủ | **Trả lời bù trong 24 giờ** |
| 7 | Giới hạn | **Giống hệt Bot sự kiện Zalo**: một câu một lúc, chờ ngẫu nhiên 20–60 giây (khách chỉnh), cùng người cách 12 giờ, nghỉ tối thiểu 30 giây giữa hai câu; không trần theo giờ / ngày |

Còn chờ:

| # | Câu | Đề xuất |
|---|---|---|
| 8 | Câu trả lời bị TikTok ẩn (`status: 2`) bao nhiêu lần liền thì tạm dừng bot | **3 lần liền**; nghỉ lúc đầu 24 giờ (nhóm câu B), anh đổi cùng ngày 14/12: **cố định 6 giờ** (V792) |
| 9 | Câu cho khách | **Anh duyệt cả 5 nhóm 14/12** ([danh sách](TIKTOK_EVENT_BOT_TEXTS.md)) |
| 10 | Mục menu "Bot sự kiện" trên Web | **Hiện khi Zalo hoặc TikTok bật** (14/12) |

## Nguồn ngoài đã đọc

- Metricool, quản lý comment trên TikTok Studio: https://metricool.com/tiktok-comments/ , https://metricool.com/tiktok-messages/
- Thư viện `tiktok-business` (liệt kê `/business/comment/reply/create/`): https://lib.rs/crates/tiktok-business
- Windsor.ai, trả lời comment tài khoản TikTok tự nhiên: https://windsor.ai/documentation/actions/tiktok-organic/reply-to-comment/
- Wati, tự động trả lời comment TikTok (cần tài khoản đủ điều kiện TikTok Business API; trả lời công khai, nhắn riêng tuỳ chọn):
  https://support.wati.io/en/articles/18681966-how-to-manage-tiktok-comments-and-set-up-comment-automation-in-wati
