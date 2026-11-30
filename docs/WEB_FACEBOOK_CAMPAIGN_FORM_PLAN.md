# Phương án: tạo chiến dịch Facebook từ Web bằng form Facebook riêng, giao diện tối ưu cho Web

Ngày 30/11/2026. Yêu cầu của anh: "Lên phương án tạo chiến dịch facebook từ webapp, y hệt như desktop app. Tạo form
facebook riêng cho các chiến dịch facebook, tương ứng với menu mới. Lên phương án, chưa code."

**Trạng thái (cập nhật 30/11/2026 tối): đã code đợt 0 + đợt 1 theo yêu cầu ("Tạo nhánh mới từ dev 1, rồi thực thi cho xong"):** DB [V696](WEB_FACEBOOK_CAMPAIGN_FORM_V696.md) (chưa apply), API + Web ở akaAgentWebApp nhánh `claude/web-facebook-campaign-form` (chưa deploy, công tắc `web.facebook_campaign_form` mặc định tắt). Các câu ở mục 10 lấy theo đề xuất. Mọi số đo dưới đây đọc chỉ đọc ngày 30/11/2026.

**Anh chốt 30/11 sau khi xem bản đầu: "Không cần y hệt. Tối ưu UI."** Từ đó: giao diện form thiết kế lại cho Web (mục 4),
không bám bố cục, thứ tự phần hay câu chữ của form Desktop. Điều giữ nguyên là phần máy: bản ghi Web tạo ra phải chạy đúng
trên bộ chạy Desktop (mục 6). Bản thiết kế 5 màn: https://claude.ai/artifact/QxzYdWtsSGXkZ12GRvZRGj (chưa duyệt).

"Menu mới" em hiểu là: nút "Thêm chiến dịch ▾" ở trang Chiến dịch của Web có thêm mục **"Thêm chiến dịch Facebook"**,
mở form Facebook riêng (không dùng Form 1 / Form 2 của Zalo, SMS). Nếu anh muốn một mục riêng ở thanh bên trái thì xem
câu 1 ở mục 10.

Ba bản kiểm kê có file:dòng cho từng ý (tiếng Anh, do phiên rà soát ghi lại, dùng khi code):
[form Desktop](web-facebook-campaign-form/desktop-form-inventory.md) (13 loại, ma trận phần, từng ô, luật lưu),
[bộ chạy Desktop cần gì](web-facebook-campaign-form/desktop-runtime-contract.md) (khoá bộ chạy đọc, media, 20 rủi ro),
[form và API của WebApp](web-facebook-campaign-form/webapp-form-map.md) (các chỗ đang chặn Facebook, phần dùng lại được).
Nguồn đã đọc:
form Desktop `src/renderer/src/components/CampaignPanels/CampaignFormModal.tsx` (18.745 dòng), bộ chạy
`src/main/services/campaignScheduler.ts`, WebApp `apps/web/src/features/CampaignFormPage.tsx`, `apps/api/src/modules/aka-agent-control/`,
`packages/campaign-core`, `packages/control-api`, tài liệu `docs/FACEBOOK_CAMPAIGNS.md` + `FACEBOOK_CAMPAIGNS_PLAN.md` của WebApp,
`docs/WEB_FACEBOOK_CAMPAIGNS_V476.md`.

## 1. Hiện trạng

### 1.1 Web hôm nay

- Web / iOS chỉ **xem** chiến dịch Facebook, Dừng / Tiếp tục và Xoá (V476). Tạo, sửa, nhân bản, nháp, Thêm data, đổi
  trạng thái dòng data đều bị chặn với mã `facebook_campaign_read_only` (10 chỗ trong API).
- Công tắc `web.facebook_campaigns` đang là `{"enabled":true,"organizationIds":[1],"facebookOnlyLogin":false}`: phần chỉ
  xem **mới bật cho tổ chức 1**. 246 tổ chức đang có gói Facebook còn hạn.
- DB chặn cứng: `create_control_campaign` chỉ nhận tài khoản `zalo` / `sms` và loại chiến dịch `zalo` / `sms`;
  `update_control_campaign_atomic`, `add_control_campaign_input_rows`, `update_control_campaign_input_statuses_atomic`
  cũng vậy. Muốn tạo từ Web phải có migration.
- Form Web (Form 1 và Form 2 là một tệp 3.619 dòng) và toàn bộ `packages/campaign-core` gõ kiểu theo danh mục Zalo / SMS.
  13 loại Facebook nằm ở danh mục riêng chỉ để hiển thị.
- Web chưa có: danh sách tài khoản Facebook cho form, danh sách group / bạn bè / page của tài khoản Facebook, Quét data
  Facebook, Nhóm data loại Facebook, mẫu nội dung kênh Facebook, AI điền form cho 5 box Facebook (15–19).

### 1.2 Desktop hôm nay

13 loại chiến dịch Facebook, số tạo trong 30 ngày:

| Loại | Tạo 30 ngày | Tổ chức |
|---|---|---|
| Đăng bài vào group | 1.896 | 169 |
| Comment seeding vào danh sách bài post | 506 | 31 |
| Đăng bài lên trang cá nhân | 327 | 10 |
| Đăng bài lên fanpage | 202 | 4 |
| Comment seeding vào group/page/profile | 153 | 34 |
| Tìm kiếm data trong group | 108 | 11 |
| Lướt newsfeed và tương tác | 82 | 15 |
| Tham gia vào group | 61 | 21 |
| Gửi tin cho khách từng inbox với page | 56 | 15 |
| Tìm kiếm data bằng search | 52 | 19 |
| Nhắn tin & Kết bạn đến UID | 29 | 13 |
| Mời vào group | 4 | 1 |
| Nhắn tin đến bạn bè | 3 | 3 |

Form Desktop có tới 19 phần, mỗi loại hiện một tập con:

| Loại | Các phần theo thứ tự |
|---|---|
| Đăng trang cá nhân | Cài đặt chung, Nội dung, Lịch chạy, Giới hạn |
| Lướt newsfeed | Cài đặt chung, Cài đặt newsfeed, Lịch chạy, Giới hạn |
| Đăng fanpage | Cài đặt chung, [Cách thêm data], Danh sách fanpage, Phương thức đăng, Nội dung, Lịch chạy, Giới hạn, Kiểm tra trùng lặp |
| Đăng bài vào group | Cài đặt chung, [Cách thêm data], Danh sách group, Nội dung, Kiêm comment, Kiêm up tin, Lịch chạy, Giới hạn, Kiêm nghỉ và lướt Facebook, Kiểm tra trùng lặp, Cài đặt thêm, Sau khi chạy: đưa vào nhóm |
| Nhắn tin bạn bè | Cài đặt chung, [Cách thêm data], Danh sách bạn bè, Nội dung, Lịch chạy, Giới hạn, Kiểm tra trùng lặp, Sau khi chạy |
| Nhắn tin & Kết bạn UID | Cài đặt chung, Tuỳ chọn hành động, [Cách thêm data], Danh sách UID, Nội dung, Lịch chạy, Giới hạn, Kiêm nghỉ, Kiểm tra trùng lặp, Sau khi chạy |
| Gửi tin khách inbox Page | Cài đặt chung, Danh sách khách inbox Page, Nội dung, Lịch chạy, Giới hạn, Kiểm tra trùng lặp, Sau khi chạy |
| Comment seeding group/page/profile | Cài đặt chung, [Cách thêm data], Danh sách, Điều kiện tìm kiếm bài post, Nội dung, Lịch chạy, Giới hạn, Kiêm nghỉ, Cài đặt thêm, Sau khi chạy |
| Comment seeding bài post | Cài đặt chung, [Cách thêm data], Danh sách bài post, Nội dung, Lịch chạy, Giới hạn, Cài đặt thêm, Sau khi chạy |
| Tham gia group | Cài đặt chung, [Cách thêm data], Danh sách group, Lịch chạy, Giới hạn, Sau khi chạy |
| Mời vào group | Cài đặt chung, Tuỳ chọn hành động (group nhận lời mời), [Cách thêm data], Danh sách bạn bè, Lịch chạy, Giới hạn, Sau khi chạy |
| Tìm data trong group / bằng search | Cài đặt chung, Cấu hình tìm kiếm, Điều kiện chạy, [Cách thêm data], Danh sách group / từ khoá, Xử lý data tìm được, Lịch chạy, Giới hạn |

Những điều về cách Desktop lưu, quyết định cách làm trên Web:

- Một hàm dựng duy nhất ghi **khoảng 190 khoá `extra_settings` cho mọi loại**, kể cả khoá của Zalo / SMS / email với giá
  trị mặc định. Lúc lưu còn ép theo loại (ví dụ comment seeding ép `enableComment = true`, `commentCount = postsPerTarget`;
  đăng ẩn danh tắt Kiêm comment; Reels ép 1 tệp).
- Nhiều tài khoản = mỗi tài khoản một chiến dịch cùng cấu hình; data dùng chung hoặc chia đều.
- Tạo theo ba bước: chiến dịch ở "tạm dừng" → ghi data → chuyển sang trạng thái cuối. Bộ lập lịch quét 30 giây một lần nên
  không được để chiến dịch "chờ xử lý" khi data chưa ghi xong.
- Mọi kiểm tra nằm ở code app (gói, tài khoản, tài khoản phụ, danh tính Page, trần giới hạn ngày, cú pháp nội dung). DB
  không kiểm gì với người ghi bằng `service_role`.
- Chiến dịch up tin ("Up tin cho chiến dịch …") do **bộ chạy** tạo lúc chạy, không phải form. Liên kết đẩy data của chiến
  dịch tìm data do hàm DB tạo từ các mảng `find*TargetCampaignIds` trong `extra_settings`.
- Desktop có hai form (form thường và form Agent) là hai bản chép tay giữ đồng bộ. Web chỉ làm **một** form.

### 1.3 Bộ chạy Desktop cần gì ở bản ghi chiến dịch

- Chiến dịch chỉ chạy khi `staff_id` của chiến dịch = nhân viên đang đăng nhập Desktop = nhân viên sở hữu tài khoản; trạng
  thái "chờ xử lý", `provisioning_state = 'ready'`, `schedule` có giá trị và đã tới giờ.
- Tài khoản phải "đã đăng nhập" và **đang mở tab trình duyệt trên Desktop**. Không thì chiến dịch chờ với ghi chú "Tài
  khoản chưa mở tab trình duyệt". Web tạo xong mà Desktop tắt thì chiến dịch đứng yên.
- **Media chỉ có link kho (không có đường dẫn máy) chạy được** cho đăng bài (ảnh + video), ảnh comment, tệp tin nhắn, inbox
  Page: bộ chạy tìm tệp trên máy trước, không có thì tải `cloudUrl` (hạn 60 giây mỗi lần tải, tải lại cho từng data).
  Kho Media của Web và Desktop là một (`auto_media_files`, cùng bucket R2).
- 30 ngày qua: 1.955 / 3.480 chiến dịch Facebook có media; **1.394 (71%) chỉ có tệp trên máy**, 559 chỉ có tệp ở kho. Web
  đọc chiến dịch Desktop thì đang bỏ các tệp trên máy khỏi dữ liệu trả về; nếu form sửa lưu lại nguyên như vậy thì mất ảnh.
- Danh sách page, group đã tham gia, bạn bè nằm trong DB (`auto_account_contacts`, loại `page` / `group` / `person`),
  nhưng chỉ có sau khi Desktop quét bằng trình duyệt. Mẫu 200 tài khoản đang đăng nhập: 139 tài khoản có danh sách group,
  28 có danh sách page, 24 có danh sách bạn bè.
- "Chạy bằng Page": bộ chạy kiểm lại mỗi lượt, `runAsPageUid` + `runAsPageName` phải khớp đúng một dòng page trong DB.
- **Khách inbox Page chỉ lưu trên máy Desktop** (SQLite), DB không có. Web không có nguồn để chọn.
- Khi một lượt đang chạy, bộ chạy giữ bản cấu hình của lượt và có ghi ngược `extra_settings` (con trỏ nguồn bài, up tin).
  Sửa từ nơi khác trong lúc chạy có thể bị ghi đè. Bảng không có trigger đặt `updated_at`.

## 2. Nguyên tắc

1. **Desktop vẫn là nơi chạy duy nhất.** Web chỉ tạo và sửa bản ghi; bộ chạy Desktop không đổi.
2. **Giao diện tối ưu cho Web, không chép Desktop.** Form hỏi theo việc khách muốn làm, chỉ hiện những gì việc đó cần,
   phần còn lại có giá trị mặc định và gấp lại. Đủ chức năng của Desktop cho từng loại, nhưng cách bày khác (mục 4).
3. **Phần máy phải khớp bộ chạy.** Bản ghi Web tạo ra phải cho bộ chạy Desktop cùng hành vi như bản ghi Desktop tạo với cùng
   lựa chọn: đúng mọi khoá bộ chạy đọc, đúng các chỗ ép theo loại, đúng hình dạng dòng data. Không cần trùng từng khoá của
   khối 190 khoá; khoá bộ chạy không đọc thì không ghi. Form Desktop phải mở và sửa được chiến dịch Web tạo (mục 6).
   Chỗ nào Web không làm được như Desktop thì nói rõ ngay tại chỗ đó và chỉ cách làm (mục 4.3).
4. **Form riêng, mã riêng.** Không nhét Facebook vào `CAMPAIGN_ACTIONS` hay Form 1 / Form 2: danh mục đó dùng chung với iOS
   và Agent, thêm vào là iOS hiện loại Facebook mà không có form.
5. **Kiểm ở máy chủ.** API và hàm DB kiểm lại mọi thứ Desktop đang kiểm ở tiến trình chính. Bản Web / iOS cũ không khai báo
   hỗ trợ thì vẫn bị từ chối như hôm nay.
6. **Mở theo công tắc**, mặc định tắt, tắt lại được ngay mà không cần deploy.
7. Không thêm vòng hỏi lặp, kết nối hay tiến trình nền mới. Form chỉ đọc khi mở và khi người dùng thao tác.

## 3. Menu và đường dẫn

| Nhân viên | Nút ở trang Chiến dịch | Danh sách khi bấm |
|---|---|---|
| Có Zalo / SMS và có Facebook | "Thêm chiến dịch ▾" | Các mục hiện có, thêm nhóm **"Facebook"**: "Thêm chiến dịch Facebook" (dòng giải thích "Đăng bài, comment, nhắn tin, tìm data. Chạy trên app Desktop.") |
| Chỉ có Facebook | "Thêm chiến dịch" (nút thường) | Mở thẳng form Facebook. Bỏ dòng "Chiến dịch Facebook được tạo và sửa trên app Desktop." |
| Không có gói Facebook hoặc công tắc tắt | Như hôm nay | Như hôm nay |

- Đường dẫn: `/campaigns/new/facebook` (tạo), `/campaigns/new/facebook?clone=<id>` (nhân bản), `/campaigns/<id>/edit`
  (trang sửa tự nhận chiến dịch Facebook và nạp form Facebook).
- Form Facebook là trang nạp riêng (lazy), vì tệp chính của Web đã hai lần chạm trần 2 MiB của bộ nhớ đệm PWA.
- Menu dòng của chiến dịch Facebook có thêm Sửa, Nhân bản, Thêm data (hôm nay ẩn). Loại chưa hỗ trợ ở đợt hiện tại thì
  vẫn ghi "Sửa trên app Desktop".
- Thêm mục chỉ sửa hàm thuần `campaignCreateChoices` và bài kiểm đếm mục menu.

## 4. Form Facebook trên Web

Bản thiết kế: https://claude.ai/artifact/QxzYdWtsSGXkZ12GRvZRGj (5 màn: chọn việc, form Đăng bài vào group, chọn group, sau
khi lưu, điện thoại). Số liệu, tên tài khoản và tên group trong bản thiết kế là dữ liệu mẫu.

### 4.1 Cách bày, khác Desktop ở đâu

| Desktop hôm nay | Web đề xuất | Vì sao |
|---|---|---|
| Chọn loại trong danh sách thả xuống 13 tên dài, xếp theo tên | Màn "Bạn muốn làm gì trên Facebook?": 4 nhóm việc (Đăng bài, Tương tác, Nhắn tin, Tìm data), mỗi việc một thẻ có một dòng giải thích; hàng "Dùng gần đây" và bản nháp đang dở ở trên cùng | 5 loại chiếm 85% số chiến dịch; khách chọn theo việc, không theo tên kỹ thuật |
| Tới 12 phần xếp dọc cho Đăng bài vào group, phần nào cũng mở | 4 khối đánh số: Tài khoản đăng → Đăng vào đâu → Nội dung → Khi nào chạy. Mọi thứ khác nằm ở "Cài đặt thêm", gấp lại, mỗi dòng ghi giá trị đang dùng | Khách điền 4 khối là tạo được; phần ít đổi không chắn đường |
| Kiêm comment, Kiêm up tin, chia sẻ là ba phần riêng | Gom vào khối Nội dung dưới tiêu đề "Sau khi đăng xong mỗi bài", mỗi việc một công tắc, bật mới hiện ô của nó | Ba việc này cùng trả lời một câu: đăng xong thì làm gì |
| Giới hạn hành động: nhiều ô số theo từng mã thao tác | "Tốc độ đăng": Chậm / Vừa (mặc định) / Tự đặt; Tự đặt mới hiện đủ ô số như Desktop | Phần lớn khách dùng mặc định; số cụ thể của hai mức sẵn chốt lúc code theo mặc định Desktop và trần gói |
| Không có tóm tắt | Cột phải luôn hiện: bài sẽ trông thế nào (theo từng mẫu), chiến dịch sẽ làm gì (số tài khoản × số group, giờ bắt đầu, dự kiến xong) | Khách thấy hậu quả của lựa chọn trước khi lưu |
| Lưu xong mới biết chiến dịch không chạy vì chưa mở tab | Khung "Sẵn sàng chạy chưa" trong form và màn sau khi lưu: app Desktop bật chưa, từng tài khoản đã đăng nhập và mở tab chưa, cần làm gì | Chiến dịch Web tạo chỉ chạy khi Desktop sẵn sàng; phải nói trước |
| Group cần duyệt bài: một ô chọn trong Cài đặt thêm | Ngay dưới danh sách group: "6 group cần quản trị viên duyệt bài" kèm ô "Bỏ qua 6 group này" | Quyết định nằm cạnh dữ liệu nó áp vào |
| Chọn group qua cửa sổ Quét data nhiều tab | Bảng chọn group: tab theo tài khoản và "group cả hai cùng tham gia", tìm theo tên, lọc "Đăng được ngay" / "Cần duyệt bài", ghi ngày đăng gần nhất, ghi ngày danh sách được cập nhật | Web chỉ đọc danh sách đã quét nên phải cho lọc nhanh và nói rõ độ mới |
| Báo lỗi bằng hộp thoại lúc bấm Lưu | Báo ngay tại ô; lúc lưu gom các chỗ còn thiếu thành danh sách bấm để tới | Bớt vòng lưu rồi sửa |
| Một bố cục cho màn hình rộng | Điện thoại: từng bước một màn (4 bước), thanh nút dính đáy, dòng tóm tắt các bước trước bấm để sửa | Web và PWA dùng nhiều trên điện thoại |

Mỗi loại dùng chung khung 4 khối, khối nào không áp dụng thì không hiện:

| Loại | Khối hiện | Khác biệt chính |
|---|---|---|
| Đăng trang cá nhân | Tài khoản, Nội dung, Khi nào chạy | Không có khối "Đăng vào đâu"; có Reels, phông nền |
| Đăng fanpage | Tài khoản, Chọn page, Nội dung, Khi nào chạy | Chọn trong danh sách page đã quét |
| Đăng bài vào group | Đủ 4 khối | Có "Sau khi đăng xong mỗi bài" |
| Comment vào bài viết | Tài khoản, Danh sách link bài, Nội dung comment, Khi nào chạy | Dán link hoặc Nhóm data |
| Comment trong group, page, trang cá nhân | Tài khoản, Danh sách nơi comment + điều kiện chọn bài, Nội dung comment, Khi nào chạy | Điều kiện chọn bài (từ khoá, AI) nằm trong khối 2 |
| Lướt newsfeed | Tài khoản, Làm gì khi lướt, Khi nào chạy | Không có data |
| Tham gia group, Mời vào group | Tài khoản, Danh sách, Khi nào chạy | Không có nội dung |
| Nhắn tin UID, Nhắn tin bạn bè | Tài khoản, Gửi cho ai, Nội dung (tin nhắn, kết bạn), Khi nào chạy | UID: có "Đề xuất của Facebook" |
| Tìm data trong group / bằng từ khoá | Tài khoản, Tìm ở đâu, Lấy gì và lọc thế nào, Kết quả đưa đi đâu, Khi nào chạy | Khối "Kết quả đưa đi đâu" thay cho Nội dung |

### 4.2 Phần giữ đủ chức năng như Desktop

Mọi cài đặt Desktop có cho một loại thì form Web của loại đó cũng đặt được, chỉ khác chỗ nằm: nội dung nâng cao, biến thể,
nội dung từ bài viết nguồn, Reels, phông nền, Chạy bằng Page, tài khoản phụ, chia đều data, nhiều khung giờ, lặp lại sau khi
chạy xong, ngày kết thúc, nghỉ và lướt Facebook, kiểm tra trùng lặp, ẩn danh, xáo trộn group, rời group khi chờ duyệt, like
bài khi comment, Sau khi chạy: đưa vào nhóm (API Web đã có sẵn cho Desktop gọi), đồng bộ Google Sheet (hợp đồng đã có 8 loại
Facebook), kiểm cú pháp nội dung (đã có kênh `facebook`). Câu báo lỗi viết lại cho gọn, không bắt buộc trùng chữ Desktop.

### 4.3 Chỗ Web không làm được như Desktop và cách xử lý

| Việc trên Desktop | Vì sao Web không làm y vậy | Cách làm trên Web |
|---|---|---|
| Chọn tài khoản Facebook | Web chưa có danh sách tài khoản Facebook cho form (đã chốt không hiện ở trang Tài khoản) | API mới chỉ dùng cho form: tài khoản Facebook của nhân viên kèm trạng thái đăng nhập, checkpoint, "chạy ngẫu nhiên", app Desktop bật / tắt, tab đã mở chưa (ảnh chụp bộ chạy đã có). Vẫn không hiện ở trang Tài khoản. |
| Ảnh / video "Chọn từ máy tính" (lưu đường dẫn máy) | Trình duyệt không có đường dẫn máy | Chỉ có "Chọn từ Media"; tệp chọn từ máy tính được tải lên kho Media rồi gắn vào chiến dịch bằng link kho. Bộ chạy tải về khi chạy. |
| Video lớn | Kho Media giới hạn ảnh 5 MB, tệp khác 25 MB; Desktop không giới hạn video chọn từ máy; bộ chạy tải mỗi tệp tối đa 60 giây, tải lại cho từng data | Câu 3 ở mục 10. Đề xuất: giữ trần 25 MB ở đợt 1, quá thì báo "Video lớn hơn 25 MB: tạo chiến dịch này trên app Desktop". |
| Sửa chiến dịch Desktop có ảnh trên máy | Web không xem được tệp trên máy; hôm nay API bỏ các tệp đó khi trả về | API trả tệp trên máy dạng thẻ khoá "Ảnh trên máy Desktop: <tên tệp>" (không có đường dẫn). Lưu thì máy chủ **giữ nguyên** các tệp đó từ bản đang lưu trong DB; người dùng chỉ gỡ được, không sửa được. |
| "Chọn nhóm", "Chọn bạn bè", "Chọn page" (Quét data bằng trình duyệt) | Web không có phiên Facebook | Đọc danh sách Desktop đã quét trong DB, có tìm kiếm, lọc "đã tham gia", "cần duyệt bài", ghi "Cập nhật lần cuối …". Chưa có danh sách thì hướng dẫn mở app Desktop → Quét data. Quét lại từ Web để đợt 3 (Web gửi yêu cầu, Desktop đang mở tự quét). |
| "Tải page" cho Chạy bằng Page | Như trên | Chọn trong danh sách page đã quét; máy chủ kiểm đúng luật Desktop (page còn trong danh sách, tên khớp, không dùng với tài khoản phụ, chỉ 6 loại hỗ trợ). |
| Nguồn Quét data cho Nhắn tin UID (người comment, người like, thành viên group, bạn của profile) | Chỉ quét được bằng trình duyệt | Web có: dán / tệp / Google Sheet, Nhóm data, "Đề xuất của Facebook". Các nguồn quét: làm trên Desktop rồi đưa vào Nhóm data. |
| Nhóm data loại Facebook | Web mới mở Nhóm data loại SĐT và Zalo | Đợt 2 mở chọn Nhóm data loại Facebook (UID, group, page, link bài) cho form; cách ghi dùng lại hàm DB Desktop đang gọi. |
| Tạo luôn chiến dịch nhận data trong form tìm data (form lồng) | Cần form Facebook lồng nhau | Đợt 2. Đợt đó: chọn chiến dịch có sẵn, hoặc "Tạo chiến dịch nhận data" mở form Facebook ở chế độ nháp như Desktop. |
| Chọn khách inbox Page | Danh sách chỉ nằm trên máy Desktop | Không tạo được trên Web cho tới khi Desktop đưa danh sách lên máy chủ (đợt 3, cần sửa và phát hành Desktop). Tới lúc đó mục này ghi "Tạo trên app Desktop". |
| AI điền từng box ("aka Cài đặt") | Web mới có box Cài đặt chung, Nội dung, Lịch, Giới hạn | Bốn box đó dùng được ngay (bỏ khoá Page của box Cài đặt chung). Năm box riêng Facebook (15–19) đợt 3: thêm mã khu vực Web cho cấu hình có sẵn và chép bộ đọc kết quả từ Desktop. |
| Lưu nháp | Bảng nháp dùng chung Desktop / Web / iOS | Nháp Facebook của Web lưu vào bảng đó với dấu riêng; iOS và bản Web cũ không thấy (API đã lọc theo danh mục). Desktop có mở được nháp Web hay không: kiểm ở đợt 0, mặc định là không hiện chéo. |
| Tài khoản "chạy ngẫu nhiên" | Bộ chạy tự chọn thứ tự và số lượng, không theo lịch chiến dịch | Form cảnh báo ngay khi chọn tài khoản đó, như Desktop đang xử lý. |

### 4.4 Sau khi lưu

- Thông báo lưu xong kèm tình trạng thật: app Desktop đang tắt, tài khoản chưa đăng nhập, checkpoint hoặc chưa mở tab thì
  nói rõ chiến dịch sẽ chờ tới khi nào. Dữ liệu lấy từ ảnh chụp bộ chạy đã có, không thêm lượt đọc định kỳ.
- Chiến dịch up tin do Desktop tạo lúc chạy sẽ hiện trong danh sách Web như hôm nay.

## 5. Kỹ thuật

### 5.1 Gói dùng chung (akaAgentWebApp)

- `packages/control-api/src/facebookCampaignForm.ts` (hợp đồng) và `packages/campaign-core/src/facebook/` (luật thuần):
  - khối nào hiện theo loại, mặc định từng ô, các chỗ ép theo loại;
  - `buildFacebookCampaignSave(model)` → cột chiến dịch + `extra_settings` gồm mọi khoá bộ chạy đọc cho loại đó + dòng data
    (ví dụ từ khoá nằm ở `uid`, link fanpage nằm ở cột `email`, `multiDailyTimeSlots` là chuỗi `08:00,09:00`,
    `enableMessage` luôn ghi rõ);
  - `facebookFormFromCampaign(config)` cho sửa / nhân bản; khoá không thuộc form (con trỏ của bộ chạy, khoá ẩn được giữ)
    đi qua nguyên vẹn.
- Nguồn chép là hàm dựng của Desktop (`buildCampaignSaveBundleItems`) và các module `src/shared` liên quan
  (`facebookGroupPostShare`, `facebookRestBrowse`, `campaignDeliveryCooldown`, `campaignActionDescriptors`…). Module nào
  Desktop đã tách ở `src/shared` thì chép nguyên văn như các hợp đồng dùng chung khác.
- **Không sửa form Desktop trong dự án này.** Chuẩn để so là bộ chạy Desktop (mục 6), không phải bố cục form Desktop.
- `CampaignActionCode`, `CAMPAIGN_ACTIONS`, `isEditableCampaign` giữ nguyên nghĩa cho iOS; thêm kiểu và hàm kiểm riêng cho
  form Facebook.

### 5.2 API (akaAgentWebApp `apps/api`)

Module mới cạnh `aka-agent-control`, cùng cổng phiên, chỉ mở khi request khai báo hỗ trợ (header mới, bản cũ không gửi):

- Đọc cho form (một lượt khi mở): loại được dùng và được hiện, tài khoản Facebook + trạng thái, trần giới hạn theo gói,
  các cài đặt hệ thống form cần (`facebook.max_comments`, số data tối đa, kiểu kiểm cú pháp, công tắc lặp lại).
- Danh bạ của một tài khoản Facebook theo loại (group / bạn bè / page), phân trang, tìm kiếm. Chỉ đọc
  `auto_account_contacts` của tài khoản thuộc nhân viên.
- Tạo (một hoặc nhiều tài khoản, có khoá chống gửi trùng), sửa, nhân bản, Thêm data, đổi trạng thái dòng data.
- Kiểm ở máy chủ, đúng các bước Desktop làm ở tiến trình chính: gói cho loại (fanpage tách riêng), tài khoản thuộc nhân
  viên và còn dùng được, luật tài khoản phụ, danh tính Page, kẹp giới hạn ngày theo gói, trần số comment, hợp đồng nội
  dung nâng cao, cú pháp nội dung, ngày kết thúc, đăng ký lặp lại (`aka_agent_campaign_repeat_sync_v1`), số data tối đa.
- Media: chuẩn hoá cả `images`, `commentImages`, media của nội dung nâng cao; chỉ nhận link kho của chính tổ chức; tệp
  trên máy của bản đang lưu được giữ lại ở máy chủ, không tin dữ liệu từ trình duyệt cho phần này.
- Các chỗ đang trả `facebook_campaign_read_only` giữ nguyên cho client không khai báo hỗ trợ.

### 5.3 DB (migration ở akaAgent, số lấy lúc viết)

- Hàm tạo riêng cho Facebook, làm trọn trong một giao dịch: kiểm chính sách + gói + chủ sở hữu, tạo chiến dịch "tạm dừng",
  ghi data, rồi đặt trạng thái cuối. `staff_id` / `organization_id` lấy theo tài khoản. Nhờ vậy bộ lập lịch không bao giờ
  thấy chiến dịch dở.
- Sửa: chỉ khi chiến dịch "tạm dừng", đúng `updated_at` mong đợi, không còn lượt bộ cũ lẫn lease engine; hàm tự đặt
  `updated_at`. Đây là luật Web đang áp cho chiến dịch Zalo chạy trên Desktop (V461), thêm bước kiểm lease engine.
- Thêm data và đổi trạng thái dòng: mở cho Facebook theo kiểu V476 (thêm token `facebook`, client không gửi token thì kết
  quả giống hệt hôm nay, có so md5 và so trên dữ liệu thật trước khi apply). Dòng data có khoá chống trùng trong chiến dịch.
- Chính sách: thêm khoá vào `web.facebook_campaigns`, ví dụ `"create": {"audience": "off"}` (`off` / `admin_akabiz` /
  `orgs` + danh sách / `all`). Hàm DB tự đọc chính sách nên tắt là có hiệu lực ngay.
- Chỉ dữ liệu (đợt 3): mã khu vực Web cho cấu hình AI 15–19.
- Không sửa bảng nóng, không thêm job. Migration có hàm mới làm PostgREST nạp lại schema: apply ngoài giờ cao điểm.

### 5.4 Desktop (akaAgent)

- Đợt 1 và 2: **không cần sửa, không cần phát hành** để chạy chiến dịch Web tạo. Bộ lập lịch đọc DB mỗi 30 giây.
- Kiểm ở đợt 0: bản Desktop thấp nhất còn khách dùng có tải được media chỉ có link kho không; nếu có bản không tải được
  thì hàm tạo từ chối theo bản app của máy đang gắn với nhân viên (cách V666 đã làm).
- Đợt 3 (cần phát hành Desktop): đưa danh sách khách inbox Page lên máy chủ; nhận yêu cầu quét data từ Web.

## 6. Bảo đảm chiến dịch Web tạo chạy đúng trên Desktop

1. **So trên chiến dịch thật (chỉ đọc).** Lấy mẫu chiến dịch Desktop tạo gần đây cho từng loại, đưa qua
   `facebookFormFromCampaign` rồi `buildFacebookCampaignSave`: mọi khoá bộ chạy đọc (danh sách ở bản kiểm kê bộ chạy) phải
   bằng bản gốc. Khoá bộ chạy không đọc được phép vắng. Mẫu mới mỗi vòng, tới khi ba vòng liền không lệch.
2. **Chạy bằng bộ lập lịch Desktop thật.** Bản ghi do hàm tạo của Web sinh ra (Postgres cục bộ, hàm thật) cho chạy qua bộ
   lập lịch Desktop thật với trang Facebook giả (bộ `scripts/engine-v2-facebook/`): dòng lịch sử và tiến trình phải giống
   bản ghi Desktop tạo với cùng lựa chọn.
3. **Form Desktop mở được chiến dịch Web tạo.** Mở bằng form sửa của Desktop, lưu lại không đổi gì, bộ chạy vẫn cho cùng
   kết quả (kiểm việc Desktop điền mặc định cho khoá vắng). Ngược lại, form Web mở chiến dịch Desktop tạo và lưu lại thì
   không mất khoá nào.
4. **Thử thật** trên tài khoản thử của tổ chức 1, từng loại, trước khi mở cho khách: tạo trên Web, chạy trên app Desktop.
5. **Giao diện:** Playwright với API giả cho từng loại, máy tính và điện thoại; thử với vài khách dùng Facebook nhiều trước
   khi mở rộng.

## 7. Các đợt

| Đợt | Nội dung | Phát hành |
|---|---|---|
| 0. Nền | Anh duyệt bản thiết kế (đã có 5 màn cho Đăng bài vào group; các loại khác vẽ theo cùng khung). Migration (hàm tạo / sửa / thêm data, chính sách). API đọc cho form, tài khoản, danh bạ. Hàm dựng dùng chung + bộ so trên chiến dịch thật. | Khách chưa thấy gì. |
| 1. Năm loại dùng nhiều nhất | Đăng bài vào group (cả Kiêm comment, Kiêm up tin, chia sẻ, ẩn danh, Chạy bằng Page), Comment seeding bài post, Đăng trang cá nhân, Comment seeding group/page/profile, Tham gia group. Tạo, sửa, nhân bản, Thêm data, nháp. Mục menu. | 2.943 / 3.479 chiến dịch tạo trong 30 ngày (85%). Deploy API rồi Web. Mở cho admin akaBiz, rồi vài tổ chức, rồi mọi tổ chức. |
| 2. Các loại còn lại không cần sửa Desktop | Đăng fanpage, Lướt newsfeed, Nhắn tin & Kết bạn UID, Nhắn tin bạn bè, Mời vào group, Tìm data trong group, Tìm data bằng search (cả đẩy data sang chiến dịch / Nhóm data, form lồng). Nhóm data loại Facebook trong form. | Deploy API rồi Web. |
| 3. Phần cần Desktop và phần mở rộng | Gửi tin khách inbox Page (Desktop đưa danh sách lên máy chủ). Quét data theo yêu cầu từ Web. AI năm box Facebook. Tuỳ anh chốt: form Facebook trên iOS, tạo chiến dịch Facebook bằng Agent / Trợ lý aka. | Cần bản Desktop mới cho hai mục đầu. |

Trong mỗi đợt, loại chưa hỗ trợ vẫn hiện trong bước chọn loại nhưng khoá, kèm dòng "Tạo trên app Desktop".

## 8. Mở cho khách, gỡ

Thứ tự: apply migration (ngoài giờ cao điểm, chính sách tắt) → deploy API → deploy Web → `create` = `admin_akabiz` → thử
thật từng loại → `orgs` (vài tổ chức có cả Facebook và Zalo, đang chạy Facebook hằng ngày) → `all`.

- Phần chỉ xem (V476) hiện mới bật cho tổ chức 1. Muốn khách tạo được thì phải mở phần xem cho họ trước hoặc cùng lúc.
- Tổ chức chỉ có Facebook (không Zalo / SMS) hôm nay chưa đăng nhập được Web (`facebookOnlyLogin` đang tắt). Mở tạo cho
  nhóm này là một bước riêng sau khi các bước trên chạy ổn.
- Gỡ nhanh: `create.audience = off`, có hiệu lực ngay, chiến dịch đã tạo vẫn chạy và vẫn sửa được trên Desktop.
- Gỡ API / Web: quay về image trước; client cũ không khai báo hỗ trợ nên không bị ảnh hưởng.
- Gỡ DB: bản gỡ của migration; API mới chạy được khi thiếu hàm (coi như tắt).

## 9. Rủi ro chính

| Rủi ro | Cách chặn |
|---|---|
| Bản ghi Web thiếu hoặc sai một khoá bộ chạy đọc, bộ chạy hành xử khác | Bộ so và bài chạy thật ở mục 6, chạy lại mỗi khi bộ chạy Desktop đổi |
| Form Web gọn hơn làm khách quen Desktop không tìm thấy cài đặt | "Cài đặt thêm" có đủ mọi mục, mỗi dòng ghi giá trị đang dùng; ô tìm cài đặt nếu thử với khách thấy cần |
| Khách tạo trên Web rồi không thấy chạy vì Desktop tắt / chưa mở tab | Báo tình trạng ngay lúc lưu và trên danh sách (đã có gợi ý từ app Desktop) |
| Sửa trong lúc Desktop đang chạy, bộ chạy ghi đè | Chỉ sửa khi "tạm dừng" và không còn lượt nào giữ chiến dịch |
| Mất ảnh trên máy khi sửa chiến dịch Desktop | Máy chủ giữ nguyên tệp trên máy từ bản đang lưu |
| Danh sách group / page cũ hoặc trống | Ghi ngày cập nhật, hướng dẫn quét trên Desktop; đợt 3 quét từ Web |
| Video lớn tải chậm, mỗi data tải lại | Trần 25 MB ở đợt 1 (câu 3) |
| iOS hoặc bản Web cũ lọt vào đường ghi Facebook | Header khai báo riêng + máy chủ từ chối như hôm nay |
| Tổ chức tách quyền app, chèn chiến dịch bị từ chối | Hàm tạo kiểm quyền trước và trả câu rõ |
| Tệp chính của Web vượt 2 MiB | Form là trang nạp riêng; kiểm dung lượng trong bước build |

## 10. Câu cần anh chốt (kèm đề xuất)

1. **Menu.** Đề xuất: mục "Thêm chiến dịch Facebook" trong nút "Thêm chiến dịch ▾" ở trang Chiến dịch. Cách khác: thêm
   mục riêng "Chiến dịch Facebook" ở thanh bên trái (danh sách lọc sẵn Facebook + nút tạo).
2. **Phạm vi đợt 1.** Đề xuất năm loại ở mục 7 (85% số chiến dịch tạo trong 30 ngày), gồm cả sửa, nhân bản, Thêm data.
3. **Video lớn hơn 25 MB.** Đề xuất: đợt 1 báo tạo trên Desktop. Cách khác: nâng trần kho Media cho video Facebook (cần
   xem lại hạn tải 60 giây của bộ chạy, tức sửa Desktop).
4. **Sửa chiến dịch Desktop có ảnh trên máy.** Đề xuất: giữ nguyên ảnh trên máy, hiện dạng thẻ khoá. Cách khác: không cho
   sửa trên Web chiến dịch có ảnh trên máy.
5. **Danh sách group / bạn bè / page.** Đề xuất: đợt 1 và 2 chỉ đọc danh sách Desktop đã quét; quét từ Web để đợt 3.
6. **Tổ chức chỉ có Facebook.** Đề xuất: mở sau cùng, sau khi nhóm có cả Zalo chạy ổn.
7. **iOS.** Đề xuất: chưa làm form Facebook trên iOS; iOS giữ chỉ xem.
8. **Agent / Trợ lý aka tạo chiến dịch Facebook.** Đề xuất: chưa làm (Q6 cũ đã chốt không làm trợ lý AI cho Facebook).
9. **Khách inbox Page.** Đề xuất: để đợt 3 vì phải sửa và phát hành Desktop.

Các quyết định cũ bị phương án này đảo lại, cần anh xác nhận: "trừ tạo và sửa chiến dịch" của phương án V476; Q3 (đổi trạng
thái từng dòng data: "Chưa"); Q5 (tài khoản Facebook: nay hiện trong form tạo, vẫn không hiện ở trang Tài khoản).

## 11. Ngoài phạm vi

Chạy chiến dịch Facebook ở nơi khác ngoài Desktop; đăng nhập / quản lý tài khoản Facebook trên Web; Bot từ khoá, Tin nhắn
Facebook; ba loại "Tìm data" website; sửa form Desktop.
