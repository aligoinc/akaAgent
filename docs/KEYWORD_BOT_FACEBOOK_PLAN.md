# Bot từ khoá cho Facebook (Messenger cá nhân)

> **Trạng thái:** phương án bản 7 (30/11/2026), đã thử trên Messenger thật 10:32–11:06 VN (mục 8). **Anh bảo "code đi" 30/11/2026: đã code xong phần
> database (V692), block + element (V693), bộ chạy và trang trong app ở worktree `.claude/worktrees/keyword-bot-facebook`, nhánh
> `claude/keyword-bot-facebook`; đã merge `dev_3` qua [PR #857](https://github.com/aligoinc/akaAgent/pull/857) ngày 30/11 theo yêu cầu ("merge đi"), chưa build Desktop; V692 / V693 đã apply 14:43 VN 30/11 (công tắc off).** Tình trạng, khác biệt so với phương án và cách kiểm ở mục 12.
> Số liệu lấy bằng truy vấn chỉ đọc trên `akachat` và đọc code `dev_3` `beb9cab5`, ChatApi `dev` `32cc526`,
> Chat Web `dev_1` `f6ab53b`, WebApp `dev_1` ngày 30/11/2026.
>
> **Anh đã chốt 30/11/2026:**
> 1. Đợt này chỉ làm **Messenger của tài khoản Facebook cá nhân**. Sau này mở rộng sang Zalo và loại khác.
> 2. Trang cài đặt **chỉ làm trong app Desktop** (lúc đầu chọn Web + nhúng; đổi vì 129/158 tổ chức Facebook không đăng nhập được Web).
> 3. Người lạ nhắn vào mục Tin nhắn chờ: bot **luôn trả lời**.
> 4. Bot nghe và gửi ở **trang Messenger** (`facebook.com/messages/`), không dựa vào trang chủ: "ngoài trang chủ chỉ là hộp thoại tin nhắn
>    bật lên, nó ko ổn định, và người dùng có thể tắt cái tự bật lên được".
> 5. Cơ chế từ khoá và bố cục trang theo Chat Web. Mục 10: 7 câu đầu theo đề xuất, câu 8–12 anh chọn.

## 1. Bot từ khoá trên Chat Web đang làm gì

Nguồn: ChatApi `docs/ZALO_KEYWORD_CHATBOT.md`, `packages/chat-domain/src/chatbotKeyword.ts`; trang Chat Web
`/settings/chatbot/keyword`.

| Phần | Cách làm |
|---|---|
| Bot | Một bộ quy tắc dùng chung, gán cho một hoặc nhiều tài khoản; mỗi tài khoản nhiều nhất một bot |
| Đầu vào | Câu hỏi đã gom: các tin khách nhắn liền nhau, đợi khách ngừng 20 giây + chờ thêm 15 giây |
| Điều kiện | Nhiều điều kiện nối Và / Hoặc; mỗi điều kiện: Chứa / Không chứa, 1 trong các từ / Tất cả các từ |
| So khớp | Khớp nguyên từ, bỏ qua dấu tiếng Việt (cả hai bật sẵn, tắt được theo quy tắc); chỉ xét chữ khách gõ |
| Nhiều quy tắc khớp | Lấy quy tắc đầu tiên theo thứ tự |
| Trả lời | Chữ (biến tên khách, xưng hô, `{a\|b}`) rồi tới nhóm ảnh, tối đa 10 ảnh |
| Không trả lời khi | Nhân viên đã trả lời (có ô tích để vẫn gửi), câu hỏi quá 15 phút, hội thoại bị loại trừ, chưa đủ khoảng cách N phút của quy tắc |
| Không rõ đã gửi | Không gửi lại |
| Trang | Danh sách bot; tạo bot; trong bot có ba tab Quy tắc, Tài khoản áp dụng, Nhật ký chạy; ô thử với tin mẫu |
| Giới hạn | 50 bot, 50 quy tắc mỗi bot, 10 điều kiện, 50 từ khoá mỗi điều kiện |

Trạng thái thật 30/11/2026: công tắc `zalo.chatbot_keyword.enabled` đang bật, mới có 1 bot (tổ chức 1, đang tắt, 0 quy
tắc). **Bot chưa gửi được tin nào**: worker không nhận việc khi thiếu biến `CHATBOT_INTERNAL_API_URL`
(`chatbotKeywordRunner.ts:119`), mà máy `worker` và `api` trên Fly chưa có biến `CHATBOT_INTERNAL_API_*` nào; 2 lượt
tạo lúc 14:07–14:08 ngày 28/11 vẫn `pending`, 0 lần thử. Đây là việc của bên Chat, không chặn phần Facebook.

## 2. Vì sao không bật thẳng cho Facebook được

Bot Chat Web lấy câu hỏi từ bảng gom, mà bảng gom lấy tin Zalo đã có trong database. Tin Messenger cá nhân không có ở
database nào: Meta không có API cho hộp thư cá nhân, tin 1-1 mã hoá đầu cuối, chỉ trình duyệt đang đăng nhập đọc được.
Nên phần **đọc tin và gửi tin phải chạy trong app Desktop của khách**. Phần còn lại dùng lại được.

| Phần | Dùng lại | Làm mới |
|---|---|---|
| Quy tắc, so khớp, kiểm quy tắc, mẫu gợi ý | Chép nguyên `chatbotKeyword.ts` (phần thuần) + 200 ca chuẩn `chatbotKeyword.golden.json` | |
| Trang | Bố cục, câu chữ, ô thử của Chat Web; thư viện ảnh có sẵn của app (`MediaLibraryModal`) | Viết lại trong app Desktop (React của renderer) |
| Bảng | Hình dạng bảng bot / tài khoản / quy tắc / ảnh / lượt chạy | Bảng riêng của akaAgent, sẵn cho nhiều kênh (mục 5) |
| Gom tin | Luật: đợi khách ngừng nhắn | Làm ở Desktop vì tin chỉ có ở đó |
| Gửi | Cách gõ chữ + thả ảnh của block gửi tin Messenger đang chạy chiến dịch (2855) | Thêm bước bấm Chấp nhận, bước kiểm tin đã đi |

## 3. Luồng chạy

```mermaid
flowchart LR
  W[Trang Bot từ khoá trong app Desktop] -->|lưu bot| D[(Database: quy tắc, tài khoản, nhật ký)]
  W -->|đổi là chạy theo ngay| R
  D -->|cấu hình theo phiên bản| R[Bộ chạy trong app Desktop]
  M[Trang Messenger ẩn của tài khoản] -->|tin mới: người gửi, đủ chữ, mã tin| R
  R -->|khách ngừng nhắn 20 giây: so từ khoá trên máy| R
  R -->|khớp: xin gửi| D
  D -->|cho gửi: chữ + ảnh| R
  R -->|mở đoạn chat, gửi, kiểm tin đã đi| M
  R -->|báo kết quả| D
```

1. **Nghe tin ở trang Messenger, không mở đoạn chat.** Mỗi tài khoản bật bot có một cửa sổ ẩn riêng của bot mở
   `facebook.com/messages/`, cùng phân vùng `persist:account_<id>` (cookie, proxy), không bao giờ nhận focus, tắt tiếng.
   Cửa sổ **chỉ mở khi đủ cả**: công tắc hệ thống bật, bot bật, công tắc của tài khoản trong bot bật, bot có ít nhất một quy
   tắc đang bật, tài khoản đang đăng nhập. Không giới hạn số tài khoản; mở lần lượt, cách nhau 5 giây. Không cài bot, tắt bot, tắt tài khoản, gỡ tài khoản khỏi
   bot hay đăng xuất thì không mở; đang mở thì đóng ngay (trang và bộ chạy ở cùng app).
   Khách bấm gì ở tab Trình duyệt hay trang Tin nhắn Facebook không ảnh hưởng bot. Trong trang này bot đọc **hai nguồn**:
   - kênh `BroadcastChannel('maw_cache_service_broadcast')`: ai gửi, đủ chữ, mã tin, có cả tin chờ (nguồn chính);
   - danh sách đoạn chat trên trang, 5 giây một lần, để đối chiếu: đoạn chat 1-1 có tin mới của khách mà kênh không báo sau
     10 giây thì mở đoạn chat đọc (không làm khách thấy "Đã xem", mục 8) và ghi nhận kênh đang hỏng.
   Cửa sổ rời trang Messenger, mất kết nối, máy vừa thức dậy, hoặc đã chạy 6 giờ thì tải lại trang.
2. **Gom.** Tin chữ của khách (`participantSendText`) thì đếm 20 giây; khách nhắn thêm thì đếm lại. Đang gom mà có tin của mình
   (`currentUserSend…`) thì bỏ phần đang gom: đã có người trả lời. **Trừ tin do chính bot vừa gửi**: bot nhớ các tin nó đang gửi
   và vừa gửi ở đoạn chat đó (so chữ, mã tin), không thì câu trả lời của bot làm mất câu khách vừa hỏi thêm. Tin của chiến dịch
   gửi trong lúc gom thì tính là đã trả lời. Mỗi lần gom xét riêng, câu hỏi sau không làm mất câu trước (như Chat Web). Tin nhân
   viên gửi từ điện thoại chưa thử; bước 5 vẫn đọc lại đoạn chat trước khi gửi.
3. **So khớp trên máy** bằng đúng bộ so khớp của Chat Web, trên các tin đã gom. Không khớp thì ghi một dòng `no_match` kèm chữ khách
   hỏi (mục 10 câu 8), gom nhiều dòng rồi ghi một lượt. **Tới đây bot chưa mở đoạn chat nào**, nên khách không thấy "Đã xem", nhân
   viên vẫn thấy dấu chưa đọc.
4. **Xin gửi.** Database kiểm công tắc, bot và quy tắc còn bật, đúng phiên bản, chưa trả lời câu này (khoá theo mã tin),
   đủ khoảng cách của quy tắc, khách không bị loại trừ. Đạt thì trả mẫu chữ, danh sách ảnh và mã lượt.
5. **Gửi ở chính cửa sổ đó.** Đoạn chat có trong danh sách thì bấm mở, không có (tin chờ) thì mở `facebook.com/messages/t/<UID>`; có nút "Tiếp tục" thì bấm (đoạn chat cũ trước mã hoá); có nút
   "Chấp nhận" (tin chờ) thì bấm. Đọc lại các tin cuối: đã có tin của mình sau câu hỏi thì thôi. Gõ chữ, Enter; rồi thả ảnh,
   Enter. Thấy tin `Bạn: …` kèm chữ "Đã gửi" mới tính là đã gửi; không thấy thì ghi "không rõ", **không gửi lại**.
6. **Lúc mở app hoặc tải lại trang**, trang phát lại tin cuối của từng đoạn chat (`cache-invalidation`); giờ gửi tính từ mã
   tin. Câu hỏi quá 15 phút thì bỏ, nên mở app sau một đêm bot không trả lời tin cũ.

Khách nhận trả lời sau khoảng 25–30 giây kể từ tin cuối (20 giây đợi + 5–10 giây mở đoạn chat và gõ).

Đoạn nghe kênh, đọc đoạn chat, gửi tin là **block trong database** (`auto_blocks`, chỗ tìm phần tử ở `auto_elements`), như
chiến dịch Facebook. Facebook đổi giao diện hay đổi kênh thì sửa trong database, không phải phát hành app.

## 4. Những chỗ riêng của Facebook phải xử lý

| Tình huống | Cách xử lý |
|---|---|
| Tài khoản đang ở danh tính Page (chiến dịch chạy bằng Page, hoặc khách chuyển tay) | Cookie `i_user` có mặt thì bot đứng yên và trang ghi lý do. Không làm vậy thì bot đọc hộp thư của Page và trả lời dưới tên Page |
| Tài khoản mất đăng nhập / checkpoint | Dừng theo dõi tài khoản đó, trang ghi lý do; đăng nhập lại thì chạy tiếp |
| Messenger đòi mã PIN khôi phục lịch sử | Đóng hộp như block 2855 đang làm; không đọc được đoạn chat thì ghi lý do, không đoán |
| Đoạn chat cũ chỉ có nút "Tiếp tục" | Dùng cách của V685 (bấm tối đa 3 lần) |
| Facebook báo hạn chế / giới hạn tin | Bot tự tạm dừng tài khoản đó 24 giờ rồi chạy lại, trang ghi lý do, giờ chạy lại và có nút chạy lại ngay; không khoá thao tác của chiến dịch |
| Chiến dịch đang chạy cùng tài khoản | Chạy song song, mỗi bên cửa sổ riêng; bot không đọc, không ghi hạn mức hay trạng thái chiến dịch |
| Tin chờ (mục 8, bước 5) | Danh sách Messenger không hiện tin chờ mã hoá, kênh trong trang thì có; phải bấm "Chấp nhận" mới có ô nhập |
| Đoạn chat 1-1 không mã hoá (Trang doanh nghiệp nhắn tới, đoạn chat rất cũ) | Không đi qua kênh này; bot không trả lời ở đợt này |
| Messenger kêu tiếng khi có tin | Cửa sổ ẩn của bot tắt tiếng (`setAudioMuted`) |
| Mac thức tạm, máy ngủ | Theo bộ giữ sẵn có (`sleepGuard.canStartWork`) |
| Nhân viên mở trùng trên hai máy | Khoá chống trùng ở database: câu hỏi nào cũng chỉ một máy được cho gửi |

## 5. Dữ liệu và RPC

Migration mới (số lấy lúc apply; sổ production 30/11 tới V689). Mọi bảng RLS bật, thu hồi mọi quyền bảng, chỉ đi qua RPC.

**Nguyên tắc mở rộng:** làm đúng ngay những gì sau này đổi rất đắt (khoá chính, khoá chống trùng, kiểu dữ liệu của mã, hợp
đồng với app đã cài). Cột chỉ thêm vào là xong thì để lúc cần mới thêm.

Từ dùng chung: **kênh** (`channel`) là nơi bot nghe và gửi. Đợt này chỉ có `facebook_messenger`; sau này `zalo_personal`…
**Nơi áp dụng** là bộ ba `account_id` + `channel` + `endpoint_key`; `endpoint_key` để trống khi là chính tài khoản, là mã Page
khi một tài khoản Facebook có nhiều Page.

| Bảng | Cột chính | Khoá và ràng buộc |
|---|---|---|
| `auto_keyword_bots` | `id`, `organization_id`, `staff_id`, `name`, `is_enabled`, `reply_when_staff_answered`, `revision`, `created_at`, `updated_at`, `deleted_at` | Tên không trùng trong nhân viên. **Không có cột nền tảng**: cùng bộ quy tắc chạy được ở nhiều kênh |
| `auto_keyword_bot_targets` | `account_id`, `channel`, `endpoint_key` (mặc định `''`), `bot_id`, `organization_id`, `staff_id`, `is_enabled`, `wait_seconds` (20), `settings jsonb`, `paused_until`, `pause_code`, `pause_reason` | Khoá chính (`account_id`, `channel`, `endpoint_key`): mỗi nơi một bot. CHECK `channel` trong danh sách. `settings` giữ tuỳ chọn riêng của kênh |
| `auto_keyword_bot_rules` | `id`, `bot_id`, `name`, `is_enabled`, `sort_order`, `conditions jsonb`, `match_whole_word`, `match_ignore_accents`, `reply_text`, `min_gap_minutes`, `format_version` (1), `revision`, `deleted_at` | Cùng khuôn với Chat Web, thêm `format_version` |
| `auto_keyword_bot_rule_media` | `rule_id`, `auto_media_file_id`, `sort_order` | Như Chat Web |
| `auto_keyword_bot_runs` | `id`, `account_id`, `channel`, `endpoint_key`, `organization_id`, `staff_id`, `bot_id`, `bot_revision`, `rule_id`, `rule_name`, `question_key text`, `conversation_key text`, `customer_key text`, `customer_name`, `question_text`, `matched_keywords`, `status`, `steps jsonb`, `reason_code`, `error_message`, `runner`, `claim_token`, `sent_at`, `data jsonb`, `created_at` | UNIQUE (`account_id`, `channel`, `endpoint_key`, `question_key`): chốt chống trùng, **không theo bot** nên chuyển tài khoản sang bot khác cũng không trả lời hai lần. `status` dùng cùng bộ giá trị với Chat Web. Không khoá ngoại sang nơi áp dụng: gỡ tài khoản vẫn còn nhật ký. Giữ 90 ngày |
| `auto_keyword_bot_exclusions` | `account_id`, `channel`, `endpoint_key`, `kind` (`customer`), `value text`, `name`, `source` | UNIQUE năm cột đầu; Zalo thêm `kind` `phone` |

Chỉ mục của nhật ký: theo bot + ngày (trang), theo hội thoại + quy tắc + lúc gửi (khoảng cách tối thiểu), theo `created_at`
(dọn), và khoá chống trùng. Chỉ mục trên các cột khoá ngoại.

**Những chỗ bản 4 sẽ kẹt khi mở rộng, đã sửa ở trên:**

| Bản 4 | Kẹt ở đâu | Bản 5 |
|---|---|---|
| `platform` nằm ở bot | Muốn dùng cùng quy tắc cho Facebook và Zalo phải chép bot | Kênh nằm ở nơi áp dụng |
| Khoá chính là `account_id` | Một tài khoản Facebook có thêm Page thì không có chỗ ghi, phải đổi khoá chính khi đã có dữ liệu | Bộ ba tài khoản + kênh + Page |
| Khoá chống trùng là mã tin Messenger | Mã tin mỗi kênh một kiểu | `question_key` là chữ, kênh tự dựng; khoá kèm kênh |
| App cũ đọc quy tắc kiểu mới | Bộ so khớp của Chat Web đọc phép so lạ thành "chứa" và trường lạ thành "tin nhắn": app cũ sẽ **trả lời sai** khách, mà app đã cài không sửa được | `format_version`: app gửi bản cao nhất nó hiểu, database không giao bot có quy tắc cao hơn, trang báo "Cần cập nhật app". Bỏ cả bot chứ không bỏ riêng quy tắc, vì bỏ quy tắc trên thì quy tắc dưới trả lời thay |
| App cũ gặp kênh mới | Đọc nơi áp dụng Zalo rồi chạy như Facebook, hoặc lưu đè làm mất | App gửi danh sách kênh nó hiểu, database chỉ giao kênh đó; lưu từng phần (thêm / gỡ tài khoản, sửa quy tắc) kèm `revision`, không ghi đè cả danh sách |
| Một công tắc chung `audience` | Mở Zalo là mở cho mọi khách đang dùng Facebook | Công tắc riêng từng kênh |
| RPC chỉ cho Desktop | Thêm Web hay máy chủ phải viết lại | Một lõi `private.aka_agent_keyword_bot(staff, org, action, payload, client)`; hàm Desktop chỉ là lớp mỏng lấy nhân viên từ phiên, sau này thêm lớp mỏng cho Web / Fly |

**Chủ ý chưa làm** (thêm cột sau là đủ, không đổi dữ liệu cũ): hàng chờ và giữ chỗ cho máy chủ (Zalo Server), chia sẻ bot cho
đồng nghiệp, kiểu trả lời khác (AI, nhiều tin, nút bấm).

Cơ chế và trang **theo Chat Web**; chỉ khác những chỗ sau:

| Chỗ | Chat Web (Zalo) | Facebook |
|---|---|---|
| Chủ bot | Tổ chức | Nhân viên (dữ liệu akaAgent theo nhân viên) |
| Gom câu hỏi | Vòng gom trên máy chủ, 20 giây + chờ thêm 15 giây; thêm tài khoản là bật gom | Desktop gom, 20 giây, không chờ thêm; không có bước bật gom |
| Tài khoản chọn được | Zalo Server | Facebook của nhân viên; trạng thái: đang chạy / chưa đăng nhập / đang ở Page / không nghe được tin |
| Loại trừ khách | Danh sách chung của trang chatbot | Danh sách riêng của bot theo tài khoản, thêm từ nhật ký ("Không trả lời khách này nữa") |
| Biến trong nội dung | Tên khách, Anh/chị, spin `{a\|b}` | Tên khách, ngày, spin; **bỏ Anh/chị** vì Messenger không cho biết giới tính |
| Câu hỏi trong nhật ký | Đọc từ phiên gom | Lưu tối đa 500 ký tự cùng lượt chạy |
| Màu, khung trang | Chat Web | App Desktop, sáng / tối theo app (cùng bố cục, câu chữ) |

| RPC (chỉ phiên Desktop, nhân viên lấy từ phiên) | Khi nào gọi |
|---|---|
| `aka_agent_desktop_keyword_bot(p_action, p_payload)` | Trang: danh sách, tạo, sửa, tài khoản, nhật ký, loại trừ, dừng ngay |
| `aka_agent_desktop_keyword_bot_config_v1` | Bộ chạy: lúc đăng nhập, sau mỗi lần lưu ở trang, 10 phút một lần khi có bot đang bật (nhân viên sửa bot ở máy khác). **Không có bot nào thì chỉ một lần lúc đăng nhập** |
| `aka_agent_desktop_keyword_bot_reserve_v1` / `_report_v1` | Mỗi câu hỏi khớp: xin gửi, báo kết quả |
| `aka_agent_desktop_keyword_bot_log_v1` | Ghi lượt không khớp / bỏ qua theo lô |

Các hàm trên đều gọi lõi `private.aka_agent_keyword_bot`. Mọi lượt gọi gửi kèm `client`: loại app, phiên bản, các kênh hiểu
được, `format_version` cao nhất.

Công tắc `auto_system_settings` `keyword_bot`, theo từng kênh:
`{"channels":{"facebook_messenger":{"audience":"off"}}}`. Đặt `off` lúc apply, mở theo thứ tự off →
admin akaBiz → một số tổ chức → tất cả. Kênh không có trong công tắc là tắt. Kênh nào cũng tắt thì mục menu ẩn và bộ chạy
không làm gì; mở công tắc có hiệu lực khi nhân viên đăng nhập lại.

## 6. Trang (chỉ trong app Desktop)

- Mục menu "Bot từ khoá" ngay dưới "Bot sự kiện" (anh chuyển 30/11; tổ chức không có gói Zalo thì không có "Bot sự kiện", mục này nằm dưới "Tự động hóa"), chỉ hiện khi có gói Facebook và công tắc mở. Trang React của
  renderer: danh sách bot, tạo bot ba bước, trong bot ba tab Quy tắc / Tài khoản áp dụng / Nhật ký chạy như Chat Web, ô thử
  với tin mẫu.
- Chọn ảnh bằng thư viện ảnh có sẵn (`MediaLibraryModal`, bảng `auto_media_files`).
- Một kênh IPC `keyword-bot:call` cho trang; trạng thái từng tài khoản lấy thẳng từ bộ chạy qua sự kiện
  `keyword-bot:state`, không đọc database.
- Không API Web, không trang Web, không sửa đăng nhập Web.

## 7. Mở rộng sau này

Bộ chạy chia ba phần: bộ quy tắc + so khớp + xin gửi (không biết nền tảng) và một "cổng" theo nền tảng với ba việc: báo
có câu hỏi mới, đọc câu hỏi, gửi trả lời. Đợt này có cổng Messenger.

| Mở sang | Phải làm | Không phải đổi |
|---|---|---|
| Zalo QR, Zalo trình duyệt (Desktop) | Thêm `zalo_personal` vào CHECK và công tắc, viết cổng Zalo, trang cho chọn tài khoản Zalo | Bảng, khoá, lõi RPC, bộ so khớp, nhật ký |
| Zalo Server (Fly) | Như trên, thêm cột hàng chờ và lớp RPC cho worker; cài từ Web thì thêm API và trang Web | Bảng, khoá, bộ so khớp |
| Hộp thư Page chạy bằng trình duyệt | Kênh mới, `endpoint_key` là mã Page | Bảng, khoá |
| Fanpage qua webhook Meta (ChatApi #181, Chat Web #96, akaAgent #743, WebApp #273 đang mở) | Không làm ở đây: tin vào hộp thư Chat nên dùng bot của Chat Web | |

Zalo của tổ chức có Chat đã có bot từ khoá trên Chat Web: lúc mở kênh Zalo ở đây phải từ chối tài khoản đang nằm trong bot
Chat Web (nối qua `chat_zalo_account_organization.auto_account_id`), không thì khách nhận hai câu trả lời.

## 8. Kết quả thử trên Messenger thật (30/11/2026, 10:32–11:06 VN)

Script Electron của repo (33.4.11), cửa sổ ẩn cấu hình như `BackgroundPageManager`, phiên fb LD (Lee Danh, tài khoản 135)
lưu trong akaAgent trên máy Mac của anh; không đăng nhập akaAgent, không database, không chiến dịch. Người nhắn:
quangnhut27 (bạn bè, anh nhắn tay và tự xem "Đã xem") và fb MH (chưa kết bạn). Gõ chữ, thả ảnh bằng đúng
`pageController.ts` của `dev_3`. Thông báo đã đọc của Lee Danh đang bật.

| Bước | Kết quả |
|---|---|
| 1. Cửa sổ ẩn mở danh sách chat, khách nhắn 3 tin | Danh sách cập nhật trong ~1 giây; khách không thấy "Đã xem" |
| 2. Mở đoạn chat bằng tải trang | Đọc được sau 4–5 giây, đủ chữ từng tin, giờ, người gửi. **Không "Đã xem"**, dấu chưa đọc còn nguyên |
| 3. Bấm mở đoạn chat trong danh sách | Dưới 1 giây; **không "Đã xem"**, dấu chưa đọc còn nguyên |
| 4. Trả lời 1 tin 2 dòng + 1 ảnh, rồi khách nhắn "cảm ơn" | Nhận đủ, đúng xuống dòng. Chữ: 1,6 giây; ảnh: ~2 giây sau Enter thì có "Đã gửi". Tin "cảm ơn" tới lúc đoạn chat đang mở: vẫn không "Đã xem" |
| 5. Người lạ (fb MH) nhắn | Tin tới nhưng **không hiện ở danh sách chính, "Có thể bạn biết" hay "Spam"** trong 5 phút. Mở thẳng đoạn chat thì thấy; chỉ có Chặn / Xoá / Chấp nhận, không có ô nhập. Bấm Chấp nhận: có ô nhập sau 1 giây, người lạ vẫn không thấy "Đã xem", đoạn chat vào danh sách chính; trả lời tới nơi |
| 6. Kênh trong trang | Tin của khách (đủ chữ, tin 811 ký tự không bị cắt), ảnh, tin của mình đều báo trong 1 giây, **cả tin chờ**; chạy ở trang Messenger, trang chủ và trang nhóm Facebook, chỉ cần một trang mở |
| 7. Tốn máy | Một cửa sổ Messenger ẩn: ~1% CPU, 200–400 MB RAM (kể cả phần máy nén). Một cửa sổ cho mỗi tài khoản bật bot |

Chi tiết dùng khi code:
- Gói kênh: `{namespace:'snippets', source:'realtime-update'|'cache-invalidation', cache:[[key,{value:{snippet, snippetMsgId}}]]}`;
  `key` = `<UID khách>@msgr`; `snippet.snippetSenderContactId` = người gửi; `snippet.snippetType`: `participantSendText`,
  `participantSendImage`, `currentUserSendText`, `currentUserSendImage`, `currentUserSendAttachment`,
  `currentUserUnsentMessage`, `emptySnippet`; chữ ở `snippet.snippetParams.strings`; `snippetMsgId` =
  `<UID>@msgr.<số>`, `số >> 22` là giờ gửi (ms). Chú thích ảnh tới thành một tin chữ riêng.
- Nghe bằng `new BroadcastChannel(...)` chạy qua `executeJavaScript` trên trang, không cần preload hay sửa code Facebook.
- Nhãn tin trong đoạn chat: `Lúc 10:39, Quang Nhựt: gói năm`; của mình là `Bạn: …`; tin ảnh không có phần sau dấu hai chấm;
  tin cũ có ngày (`10:07 18 Tháng 11, 2026`, `Thứ Sáu 5:55sáng`). Tên có thể ở dạng Unicode NFD.
- Danh sách chat: dòng có chữ đang soạn hiện "Bản nháp: …" thay tin cuối, đang gửi hiện "Đang gửi..."; nhóm có
  `aria-label` "Nhóm chat: …" hoặc 2 ảnh đại diện; ở `/messages/requests/` mọi link của danh sách chính cũng đổi thành
  `/messages/requests/t/…`, đừng lấy theo đường dẫn.
- `/messages/t/<UID>` của người đã nhắn mã hoá vẫn mở ra đoạn chat cũ kèm nút "Tiếp tục"; bấm thì sang
  `/messages/e2ee/t/<mã đoạn chat>` (mã này khác UID).

Chưa thử: máy Windows; giao diện tiếng Anh; tài khoản đang ở Page; nhiều ảnh; tin chờ từ nhiều tài khoản (mới một); để
cửa sổ chạy nhiều giờ, qua lúc máy ngủ; tài khoản chưa khôi phục lịch sử chat bằng PIN.
Phiên fb MH bị Facebook đăng xuất một lần ngay sau khi vừa đăng nhập và mở cửa sổ thứ hai; đăng nhập lại thì bình thường.

## 9. Các đợt

| Đợt | Nội dung | Kết quả |
|---|---|---|
| 0 | Thử trên Messenger thật | Xong phần chính (mục 8) |
| 1 | Migration, bộ so khớp chép sang + 200 ca chuẩn, trang trong app | Cài được bot, chưa chạy |
| 2 | Bộ chạy Desktop: cửa sổ Messenger ẩn, nghe, gom, so khớp, trả lời chữ và ảnh, tin chờ | Chạy được cho tổ chức 1 |
| 3 | Nhật ký, trạng thái trên trang, thử Windows (160/190 nhân viên có Facebook mở app 7 ngày qua), giao diện tiếng Anh, chạy qua đêm | Đủ tính năng |
| 4 | Mở cho khách theo công tắc | |

**Trước khi code trang:** đưa anh duyệt câu chữ riêng của Facebook (trạng thái tài khoản, lý do bỏ qua, câu báo app tắt thì bot không
trả lời) qua hộp chọn; các câu còn lại lấy nguyên của Chat Web.

## 10. Đã chốt (30/11/2026)

| # | Câu hỏi | Chốt |
|---|---|---|
| 1 | Nhật ký có lưu chữ khách hỏi không? Đây là lần đầu tin Messenger của khách được lưu lên máy chủ | Lưu tối đa 500 ký tự, giữ 90 ngày; không lưu thì nhật ký chỉ có từ khoá khớp, khó biết bot trả lời đúng hay sai |
| 2 | Bot có tính vào hạn mức tin nhắn / chiến dịch không | Không, độc lập như Bot sự kiện |
| 3 | Tin chờ mã hoá không cho biết Facebook xếp vào "Có thể bạn biết" hay "Spam". Trả lời tất cả hay có điều kiện thêm | Trả lời tất cả tin chờ khớp từ khoá (đúng ý anh chốt); không khớp thì không chấp nhận, không mở |
| 4 | Nhóm chat và Marketplace | Không làm ở đợt này |
| 5 | 129 tổ chức chỉ có gói Facebook không đăng nhập được Web | Không còn cần: trang chỉ làm trong app Desktop |
| 6 | Nhân viên đã trả lời thì bot có gửi nữa không | Không; có ô tích trong bot để vẫn gửi (như Chat Web) |
| 7 | Câu hỏi quá bao lâu thì bỏ | 15 phút (như Chat Web) |
| 8 | Tin không khớp từ khoá nào thì nhật ký lưu gì | **Lưu chữ như tin khớp** (500 ký tự, 90 ngày), kể cả chat riêng với người quen |
| 9 | Chặn bot trả lời liên tục một người | **Không chặn** (như Chat Web); khách tự đặt khoảng cách tối thiểu ở quy tắc |
| 10 | Facebook báo hạn chế thì tạm dừng bao lâu | 24 giờ rồi tự chạy lại, có nút chạy lại ngay |
| 11 | Ai được dùng | Mọi tổ chức có gói Facebook còn hạn, kể cả dùng thử |
| 12 | Giới hạn số tài khoản chạy bot mỗi máy | **Không giới hạn** |

## 11. Rủi ro

| Rủi ro | Cách giảm |
|---|---|
| Facebook đổi giao diện làm bot không gửi được | Block và phần tử nằm ở database; trang báo lỗi thay vì im lặng |
| Tài khoản bị hạn chế vì trả lời tự động | Chỉ trả lời người vừa nhắn; khoảng cách tối thiểu theo quy tắc; tự tạm dừng khi Facebook báo. Trả lời mọi Tin nhắn chờ làm tăng rủi ro này |
| App tắt thì bot không trả lời | Nói rõ trên trang; không có cách chạy ở máy chủ cho tài khoản cá nhân |
| Cửa sổ ẩn làm máy khách chậm | Anh chọn không giới hạn số tài khoản (Chat Web cũng không). Mở lần lượt, cách nhau 5 giây; khách tắt bot ở bớt tài khoản khi máy yếu. Đo một cửa sổ 200–400 MB RAM, ~1% CPU; chưa đo nhiều cửa sổ cùng lúc, đo ở đợt 2 |
| Facebook đổi kênh trong trang | Kênh nội bộ, có thể đổi bất cứ lúc nào. Block nghe nằm ở database; không nhận được gói nào lúc tải trang thì trang báo "không nghe được tin" và chạy bằng danh sách chat (không thấy được tin chờ) |
| Bot và nhân viên trả lời cùng lúc | Đọc lại đoạn chat ngay trước khi gõ; còn khe vài giây |
| Hai bên cùng có bot, trả lời qua lại mãi | Anh chọn không chặn; khách đặt khoảng cách tối thiểu hoặc tắt bot |
| Nhật ký lớn vì lưu cả tin không khớp | Ghi theo lô, giữ 90 ngày, chỉ mục dọn theo ngày. Chưa đo số tin mỗi tài khoản mỗi ngày: đo ở tổ chức 1 trước khi mở rộng |

## 12. Tình trạng code (30/11/2026)

| Phần | File | Kiểm |
|---|---|---|
| Database | [V692](../migrations/migration_v692_keyword_bot.sql) + gỡ, [hợp đồng](KEYWORD_BOT_DB_V692.md) | `v692-smoke.cjs` 28/28 (PG17); `rpc-fuzz.cjs` (payload rác, mã của nhân viên khác, 10 kết nối cùng lúc, chữ lạ, tài khoản chuyển nhân viên); `rpc-scale.cjs` (600.000 lượt) |
| Block, element | [V693](../migrations/migration_v693_keyword_bot_blocks.sql) + gỡ, sinh bằng `node scripts/build-v693-sql.cjs` từ `scripts/keyword-bot/*.page.js`, `fb-messenger-reply.block.js` | `v693-smoke.cjs` 5/5 |
| Bộ so khớp | `src/shared/keywordBotMatch.ts` | `match-golden.cjs` 200/200 ca của Chat Web; `match-fuzz.cjs` so với đúng code Chat Web trên 450.000 tin giả lập, 112.500 quy tắc: khớp hoàn toàn |
| Bộ chạy | `src/main/services/keywordBot/` | `runtime-smoke.cjs` 43/43; `e2e-fuzz.cjs` bộ chạy thật + RPC thật + Messenger mô phỏng có chèn lỗi (120 hạt sạch); `runtime-soak.cjs` 24 giờ mô phỏng × 5 tài khoản; `host-smoke.cjs` 5/5 (kênh IPC, lớp gọi RPC) |
| Cửa sổ Messenger ẩn | `messengerSession.ts` + code block V693 | `messenger-electron-smoke.cjs` 27/27 (Electron thật, trang giả) |
| Trang trong app | `src/renderer/src/pages/KeywordBotPage.tsx`, `components/KeywordBot/` | `run-keyword-bot-ui-smoke.cjs` 21/21 (Chrome thật nối RPC V692 thật); `run-keyword-bot-ui-stress.cjs` 6/6 (50 bot, 50 quy tắc, 2.000 lượt, chữ lạ, bấm ngẫu nhiên) |
| Đầu-cuối | bộ chạy + cửa sổ ẩn Electron + RPC thật, Messenger giả có lịch sử (`fake-messenger-live.html`) | `shop-day-electron.cjs`: 4 tài khoản, nhiều khách nhắn cùng lúc, nhân viên chen, trang sập, mất mạng, sửa quy tắc, mở lại app |

Lệnh (PG17 Homebrew, `CHAT_REPO=<akaAgentChatApi> LC_ALL=C`): `node scripts/keyword-bot/{v692-smoke,v693-smoke,e2e-fuzz,run-keyword-bot-ui-smoke}.cjs`,
`node scripts/keyword-bot/{match-golden,runtime-smoke,host-smoke}.cjs`, `node --expose-gc scripts/keyword-bot/runtime-soak.cjs`, `node_modules/.bin/electron scripts/keyword-bot/messenger-electron-smoke.cjs` (~8 phút).
Thử bằng dữ liệu giả lập (cùng hai biến): `node scripts/keyword-bot/{match-fuzz,rpc-fuzz,rpc-scale,run-keyword-bot-ui-stress}.cjs`, `node_modules/.bin/electron scripts/keyword-bot/shop-day-electron.cjs [--seed N] [--minutes 4] [--customers 12]`.

Thử thật: `scripts/keyword-bot/live-check.cjs` dựng bộ chạy thật, cửa sổ Messenger ẩn thật (phiên đã lưu trong akaAgent) và RPC V692 trên PostgreSQL cục bộ; gửi tin thật giữa hai tài khoản thử khai ở dòng lệnh, chỉ xét và chỉ gửi tới đúng UID khách thử, không chạm production. Phải tắt app akaAgent và được anh cho phép.
Đã chạy 14:34–14:36 VN 30/11 theo yêu cầu ("Thử thật đi"; fb LD làm bot, fb MH làm khách, macOS, giao diện tiếng Việt), 5 ca đạt ngay lần đầu, xem ảnh phía khách khớp:

| Ca | Kết quả |
|---|---|
| Mở trang nghe | chạy được sau ~2 giây |
| "giá bao nhiêu vậy shop" | khách nhận "Dạ My Hu, giá thử 30/11" + dòng hai, 19 giây sau khi nhắn (trong đó 10 giây là thời gian chờ gom tin) |
| "shop ơi" rồi "cho mình xem mẫu" | gom thành một câu hỏi, trả lời chữ + 2 ảnh, đều "đã gửi" |
| "icon thôi" | trả lời 😀👍 (câu chỉ có emoji) |
| "chào buổi sáng" (không khớp) | chỉ ghi nhật ký, phía khách vẫn "Đã gửi", không hiện "Đã xem" |

Trong lúc đó trang nghe nhận 74 gói tin, 60 gói của người khác bị script bỏ qua, không ai khác nhận tin.

Thử trọn đường trong app thật, 14:50–15:15 VN 30/11 theo yêu cầu ("Bật và thử"): `keyword_bot` = tổ chức 1 từ 14:49:56 VN, app dev của nhánh này (tự đăng nhập nhutlq), cài bot trên trang, fb MH nhắn fb LD trên Messenger thật, database production:

| Ca | Kết quả |
|---|---|
| Tạo bot, 2 quy tắc, chọn ảnh từ Media, thử tin mẫu, lưu, bật | đạt, tài khoản "Đang chạy" sau vài giây |
| Khách hỏi giá (chữ hoa, có dấu) | trả lời đúng tên / ngày / hai dòng, 27 giây sau tin khách (chờ 20 giây) |
| Hai tin liền nhau, từ khoá không dấu, 2 ảnh từ Media | gom một câu hỏi, chữ + 2 ảnh "Đã gửi"; chi tiết nhật ký đủ từng bước |
| Tin không khớp | chỉ ghi nhật ký, khách không thấy "Đã xem" |
| Nhân viên trả lời sau 6 giây | bot thôi, "Nhân viên đã trả lời trước" |
| "Dừng bot ngay" | cửa sổ ẩn đóng ngay, không trả lời |
| Bật lại sau 2 phút | trả lời câu khách hỏi lúc bot tắt (tin cuối, chưa quá 15 phút) |
| "Không trả lời khách này nữa" / "Trả lời lại" | chặn và mở lại đúng |
| Sửa câu trả lời + khoảng cách 30 phút lúc đang chạy | có tác dụng ngay: "Chưa đủ khoảng cách tối thiểu"; bỏ khoảng cách thì gửi câu mới (xoay vòng emoji + tên) |
| Tắt app 5 giây sau khi khách hỏi, mở lại | bot tự chạy, trả lời bù một lần (15:12:41), không gửi trùng |
| Xoá bot | cửa sổ ẩn đóng, tài khoản thành "chưa có bot" |

12 dòng nhật ký (7 đã gửi, 2 không khớp, 3 không gửi), đều của fb MH; bot thử đã xoá (xoá mềm). fb LD mở đoạn chat fb MH theo UID luôn gặp nút "Tiếp tục" nên các lượt gửi cũng đã qua bước đó.
Sửa sau lần thử: nút chat tròn của app che nút "Lưu thay đổi"; chữ dính nhau trong chi tiết nhật ký; dòng không gửi của khách đã biết tên vẫn hiện "Khách" (bộ chạy nay nhớ tên đọc được lúc trả lời, `runtime-smoke` 41/41). Chạy lại sau khi sửa: `messenger-electron-smoke` 19/19, `shop-day-electron` hạt 41 sạch (máy tải 30+, lâu nhất 197 giây; bài nay đợi hàng đợi chạy hết rồi mới kết luận), các bài khác ở bảng trên đều đạt.

Thử tin chờ của người lạ, 16:08–16:11 VN 30/11 theo yêu cầu ("dùng tài khoản MH gửi cho tài khoản QN đó"; fb MH nhắn fb QN, chưa kết bạn, chưa từng nhắn nhau; `live-check.cjs --pending`, RPC trên PostgreSQL cục bộ):

| Ca | Kết quả |
|---|---|
| Người lạ nhắn câu không khớp | chỉ ghi nhật ký, không bấm Chấp nhận, khách không thấy "Đã xem" |
| Người lạ hỏi câu khớp (code V693) | **hỏng**: bấm "Tiếp tục" rồi "Chấp nhận" được, nhưng trang không tự hiện ô nhập trong 20 giây còn lại, lượt ghi `no_textbox`, câu hỏi bị bỏ |
| Câu sau của khách đó (mở lại đoạn chat) | trả lời được chữ + 2 ảnh, emoji |

Sửa ở [V695](../migrations/migration_v695_keyword_bot_accept_request.sql) (chỉ code block `[bot] fb_messenger_reply`, md5 `614996dd…` → `bb422f20…`, sinh bằng `node scripts/build-v695-sql.cjs`; V693 đóng băng ở `scripts/keyword-bot/v693/`; V694 đã ở nhánh của dung688; đã apply akachat 16:34:21 VN 30/11 theo yêu cầu ("Apply đi"; sổ `20261130093420`, không apply lại, md5 sổ = file `e6a0d4a1…`, chỉ dữ liệu)): nút Chấp nhận còn hiện sau 4 giây thì bấm lại (tối đa 3), 6 giây chưa có ô nhập thì mở lại đoạn chat (tối đa 3, chưa gõ gì nên không gửi trùng), chờ tới 45 giây kể từ lúc chấp nhận; `route.trace` ghi vết các bước vào `data` của lượt. Trang giả có ba ca mới (mở lại, bấm lại, mãi không có ô nhập): `messenger-electron-smoke` 20/20, `v695-smoke` 5/5, `shop-day-electron` hạt 43 sạch. **Chưa thử lại trên Messenger thật** vì fb MH và fb QN không còn là người lạ, cần một tài khoản khác.

### Ảnh + DOM lúc lỗi (30/11/2026, theo yêu cầu "nhưng mà có đủ log để khi lỗi còn xem ảnh đọc dom để fix chưa?", "Làm đi"; không đổi database)

[keywordBotEvidence.ts](../src/main/services/keywordBot/keywordBotEvidence.ts) chụp JPEG (rộng ≤ 1.280) và DOM cả trang (bỏ script, style, giá trị ô ẩn), lưu chung kho với ảnh lỗi chiến dịch
Facebook (`userData/local-data/engine-screenshots`, giữ 14 ngày / 1 GB, `source: 'keyword_bot'`). Chỉ nằm trên máy khách, gửi về khi có yêu cầu chẩn đoán. Ảnh và DOM có danh sách chat và nội dung đoạn chat đang mở.

| Lúc chụp | Tìm lại bằng |
|---|---|
| Lượt trả lời lỗi, gửi một phần, không rõ đã gửi, quá 150 giây (không chụp khi gửi được, nhân viên đã trả lời, dừng app) | `auto_keyword_bot_runs.data->>'screenshotId'` |
| Trang nghe không mở được / đọc không được / sang trang lạ (lần 1 và 3 của một đợt lỗi), bị đẩy sang trang xác minh hoặc đăng nhập (một lần lúc vừa chuyển), kênh im (lần 1 và 2) | khoảng giờ `from` / `to` (`stepKey` `keyword-bot:listen`) |

Trần 5 lần mỗi tài khoản mỗi lý do mỗi giờ; ảnh chờ ≤ 3 giây, DOM ≤ 2 giây, chụp không được thì bỏ, kết quả lượt không đổi. Lấy về như ảnh chiến dịch (máy phải đang mở app):
`select aka_agent_desktop_diagnostic_request_v1(<staff>, '{"imageIds":["<mã>"]}', '<người xin>')`, hoặc `'{"from":"…","to":"…"}'`; ghi production nên hỏi anh từng lần.
Lúc chụp cửa sổ gửi còn mở thêm vài giây, nên trang đưa cho block bị khoá lại ngay khi lượt đã chốt kết quả: block chạy dở không bấm gửi được nữa (bỏ khoá thì bài kiểm bắt được đúng một cú Enter sau khi đã báo "chưa gửi").
Thử trên Messenger thật 16:58 VN (fb LD, không gửi tin): trang nghe 51 ms và không bị ảnh hưởng, ảnh 42–53 KB, DOM gzip 34–43 KB; DOM không có cookie phiên, mã `EAA…`, `fb_dtsg`, `lsd`, mã đăng xuất, script.
Chưa thử lấy ảnh về từ máy khách qua production (đường gửi là đường có sẵn của engine Facebook, `screenshots-smoke.cjs` 10/10).

Khác với phương án:

1. **Hai cửa sổ thay vì một**: cửa sổ nghe không bao giờ điều hướng (điều hướng là mất tin đang tới), cửa sổ gửi mở khi cần, rảnh 90 giây thì đóng.
2. **Danh sách chat chỉ dùng để phát hiện kênh hỏng** (đoạn chat chưa đọc mà kênh im 10 giây: hụt một lần thì tải lại trang, hụt tiếp thì báo "Không nghe được tin nhắn mới"), chưa tự
   đọc đoạn chat để trả lời thay kênh.
3. Phải chắc đang đứng đúng đoạn chat mới gửi: địa chỉ mang UID của khách, hoặc (Messenger chuyển sang mã đoạn chat khác) thấy đúng tin khách vừa hỏi; không thì ghi "Không mở được
   đoạn chat với khách này".
4. Chỉ câu "Bạn đã đạt giới hạn về số tin nhắn đang chờ" mới tự tạm dừng tài khoản 24 giờ; chưa có dấu hiệu hạn chế nào khác chắc chắn.
5. Số migration V692 / V693 (V690 của phiên khác, V691 của nhánh dung688).
6. Khoảng cách tối thiểu tính cả lượt đang gửi chưa báo kết quả (bài ngẫu nhiên tìm ra).

Lỗi tìm ra và đã sửa khi thử bằng dữ liệu giả lập (30/11 chiều):

- Chữ cắt ở 500 ký tự rơi giữa emoji (hoặc chữ khách có ký tự NUL): Postgres từ chối cả lời gọi, lượt gửi không ghi được kết quả, một dòng nhật ký hỏng chặn mọi dòng sau. Nay cắt theo
  ký tự (`keywordDbText`), mọi phần gửi lên RPC đi qua `keywordBotDbPayload`; DB vẫn từ chối thì nhật ký bỏ đúng dòng hỏng, báo kết quả gửi lại chỉ phần chính.
- Câu trả lời chỉ có emoji: ô nhập vẽ emoji bằng ảnh nên block tưởng ô trống, không gửi ("không có ô nhập"). Nay tính cả nhãn ảnh trong ô nhập.
- Tên khách có ký tự `$` bị đổi chữ khi thay `#{FULL_NAME}`.
- Câu trả lời dài hơn 500 ký tự: tin của chính bot báo về muộn có thể bị coi là nhân viên trả lời.
- Cùng một khách: câu trước đang chờ thử lại (mất mạng) thì câu sau có thể được trả lời trước. Nay đúng thứ tự trong từng đoạn chat.
- V692: hai lượt lưu tài khoản cùng lúc khoá chéo (deadlock); tài khoản chuyển sang nhân viên khác thì người mới thấy tên bot của người cũ và người cũ còn thêm được khách loại trừ; số quá lớn
  làm RPC văng lỗi thay vì báo câu; từ khoá trùng gửi thẳng lên DB không được bỏ.
- Bảng nhật ký: tên khách rất dài đẩy các cột khác ra ngoài.

Giới hạn thấy khi giả lập cửa hàng (4 tài khoản, 14 khách mỗi tài khoản nhắn liên tục): mỗi tài khoản trả lời khoảng 8 câu mỗi phút (gửi lần lượt), khách chờ giữa 35 giây, p95 70–90 giây; app mở lại
thì chỉ xét được **tin cuối** của mỗi đoạn chat (Messenger chỉ phát lại tin cuối), nên khách hỏi giá rồi nhắn thêm "alo" trong lúc app tắt, hoặc đang xếp hàng lúc app mở lại, thì câu hỏi trước bị bỏ, không
có dòng nhật ký.

Chưa thử: bản sửa tin chờ (V695) trên Messenger thật, Windows, giao diện tiếng Anh, tài khoản đang dùng Page thật, hộp PIN thật, chạy nhiều giờ và nhiều tài khoản cùng lúc trên Messenger thật.

Thứ tự đưa lên: apply V692 (công tắc mặc định tắt) → V693 → thử thật ở tổ chức 1 (`keyword_bot` = `{"channels":{"facebook_messenger":{"audience":"orgs","organizationIds":[1]}}}`) →
build Desktop → mở cho mọi gói Facebook (`"audience":"all"`). Anh yêu cầu mở trước: `all` từ 16:06:59 VN 30/11, khách thấy khi có bản Desktop chứa phần này.
