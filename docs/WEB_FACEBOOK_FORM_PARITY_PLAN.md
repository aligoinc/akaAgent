# Form Facebook trên Web: bổ sung cho đủ như Desktop (phương án, 02/12/2026)

Anh yêu cầu 02/12: "copy full đầy đủ và y nguyên các tính năng của Desktop app sang webapp. Nghiên cứu và bổ sung", rồi
"chưa code". Rồi anh bảo "Làm A,B / làm cho đến khi xong thì thôi" (02/12): đợt A, B đã code (mục 7).  Nền: [phương án 30/11](WEB_FACEBOOK_CAMPAIGN_FORM_PLAN.md), kiểm kê
form Desktop có file:dòng ở [desktop-form-inventory.md](web-facebook-campaign-form/desktop-form-inventory.md). Số đo dưới đây
đọc chỉ đọc trên production 02/12.

## 0. Lỗi đang chặn: form báo "Chưa có tài khoản Facebook nào"

Ảnh anh gửi (nhân viên `dung`, id 15, tổ chức 1).

- Nhân viên `dung` sở hữu 2 tài khoản Facebook: "fb nuôi tài khoản" (id 70, đã đăng nhập) và "fb chạy" (id 702, chưa đăng
  nhập). Tổ chức 1 có 44 tài khoản Facebook, nhưng form chỉ liệt kê tài khoản của chính người đăng nhập, như Desktop.
- Nguyên nhân: API `bootstrap` của form (WebApp `aka-agent-control.facebookForm.ts`) đọc danh sách tài khoản bằng
  `aka_agent_control_account_snapshot` với `p_view = 'campaigns'` và `p_account_ids = []`. Với view này hàm chỉ trả `items`
  của đúng các mã truyền vào (mảng rỗng ⇒ 0 tài khoản), còn tên tài khoản nằm ở `catalog`, `metadata` của `items` luôn rỗng.
  Code form lại chỉ đọc `items[].account`. Kết quả: với mọi khách, form luôn trống.
- Kiểm trên production (giao dịch chỉ đọc): view `campaigns` + `[]` trả 0 item; view `accounts` + `p_platforms = ['facebook']`
  trả đúng 2 tài khoản kèm trạng thái đăng nhập.
- Vì sao 20 vòng kiểm thử không bắt được: bộ kiểm chạy service API thật nhưng thay hàm đọc danh sách tài khoản bằng bản giả
  (DB thử không có hàm snapshot thật).
- Cách sửa đề xuất: `bootstrap` gọi snapshot view `accounts` chỉ với token `facebook` (một lượt đọc, có cả ảnh chụp app
  Desktop). Thêm bài kiểm chạy thân hàm snapshot production trên DB thử.

## 1. Hiện trạng đo được (chiến dịch Facebook tạo trong 30 ngày)

| Loại | Số chiến dịch | Tổ chức | Form Web hôm nay tạo lại được |
|---|---:|---:|---|
| Đăng bài vào group | 3.460 | 181 | 1.443 (42%) |
| Comment vào bài post | 1.789 | 44 | 1.753 (98%) |
| Lướt newsfeed | 378 | 30 | chưa có trên Web |
| Tham gia group | 363 | 32 | 236 (65%) |
| Comment seeding group/page/profile | 336 | 49 | 85 (25%) |
| Đăng trang cá nhân | 321 | 13 | 46 (14%) |
| Đăng fanpage | 190 | 6 | chưa có |
| Tìm data bằng search | 150 | 31 | chưa có |
| Gửi tin khách inbox page | 139 | 16 | chưa có |
| Tìm data trong group | 129 | 16 | chưa có |
| Nhắn tin & kết bạn UID | 93 | 20 | chưa có |
| Mời vào group | 6 | 2 | chưa có |
| Nhắn tin bạn bè | 6 | 5 | chưa có |
| **Tổng** | **7.360** | | **3.563 (48%)** |

"Tạo lại được" = chiến dịch không dùng tính năng nào Web chưa có trong các tính năng đếm được (Nhóm data, nội dung nâng cao,
nội dung định dạng, nội dung từ bài nguồn, AI viết lại mỗi lượt, lặp lại / chạy lại, chỉ comment bài mới nhất). Mẫu nội
dung, tải tệp, Google Sheet, "Sau khi chạy" không đếm được từ bản ghi nên con số thật còn thấp hơn.

## 2. Năm loại đã có trên Web: còn thiếu gì

| # | Tính năng Desktop | Loại dùng | 30 ngày | Đã có sẵn để dùng lại | Cần làm |
|---|---|---|---:|---|---|
| 1 | Nhóm data làm nguồn chạy | đăng group, tham gia group, seeding, comment bài | 868 + 127 + 69 + 7 | Bộ chọn Nhóm data của form Zalo Web; hàm gắn nguồn Desktop đang gọi | Web: chọn nguồn + Nhóm data loại Facebook (Web mới mở loại SĐT / Zalo). **DB**: V696 ghi cứng `direct` và chặn sửa chiến dịch Nhóm data (báo nhầm "đang chạy") ⇒ migration mới |
| 2 | Nội dung có định dạng | đăng group | 1.100 | Trình soạn định dạng của form Zalo Web (`FormattedContentEditor.tsx`) | Bật cho đăng group, kiểm như `formattedContent.ts` của Desktop |
| 3 | Nội dung nâng cao (mỗi mục nội dung + media riêng, lấy từ ảnh chụp nhóm) | trang cá nhân, đăng group, fanpage, seeding | 202 + 763 + 46 + 9 | Phần "Nâng cao" của form Zalo Web | Chép cho kênh Facebook; hôm nay Web chỉ giữ nguyên khi sửa, không xem / sửa được |
| 4 | Nhóm mẫu nội dung (kênh Facebook bài / tin nhắn / comment) | mọi loại có nội dung | không đếm được | Trang Mẫu nội dung Web (API đã giữ nguyên kênh Facebook khi sửa) | Mở 3 kênh Facebook ở trang Mẫu và nút áp mẫu trong form |
| 5 | Nội dung từ bài viết nguồn (copy / chia sẻ bài nguồn, lấy kèm ảnh, AI viết lại bài nguồn) | đăng group, trang cá nhân | 119 + 65 | không | Khối mới trong Nội dung (`sourceLinks`, `includeSourceImages`, `groupPostShareFromPost`, `groupPostShareCaption`, `rewriteSourceContentWithAI`, `sourceContentAiPrompt`, `sharePost`) |
| 6 | AI: viết lại nội dung mỗi lượt, tạo nhiều nội dung, viết lại, "aka Cài đặt" từng box, đặt tên | mọi loại | 197 viết lại mỗi lượt | Nút AI + 4 box "aka Cài đặt" của form Zalo Web | Bật cho Facebook; 5 box riêng Facebook (cấu hình 15–19) thêm mã khu vực Web |
| 7 | Lặp lại sau khi chạy xong | trang cá nhân, đăng group (giờ / ngày), seeding (phút / giờ / ngày), tham gia group (ngày); comment bài post không có | 62 + 23 (+22 bản cũ "chạy lại sau x giờ") | Hợp đồng `campaignRepeat.ts`, RPC đăng ký V561, form Zalo Web đã có | Thêm vào khối "Khi nào chạy"; API gọi `aka_agent_campaign_repeat_sync_v1` sau khi lưu như đường Zalo |
| 8 | Chỉ comment vào bài mới nhất (không comment trùng) | seeding | 227 / 336 | không | Thêm ô trong khối điều kiện chọn bài |
| 9 | Thêm data bằng tệp Excel / CSV, link Google Sheet + đồng bộ liên tục, "Thêm bằng nhóm" | các loại có data | không đếm được | Cửa sổ tải data + đồng bộ Sheet của form Zalo Web (hợp đồng Sheet đã có 8 loại Facebook) | Dùng lại cho form Facebook và màn "Thêm data" |
| 10 | Sau khi chạy: đưa khách vào nhóm | đăng group, tham gia group, comment bài, seeding | không đếm | Khung "Sau khi chạy" của form Zalo Web (hợp đồng đã có loại Facebook) | Gắn vào form Facebook |
| 11 | Lưu nháp | mọi loại | | Bảng nháp dùng chung, nháp của form Zalo Web | Nháp Facebook có dấu riêng, như phương án 30/11 |
| 12 | Chọn tài khoản theo nhóm tài khoản, "Chọn tất cả" | mọi loại | | | Nhỏ |
| 13 | Ẩn loại chiến dịch theo cài đặt tổ chức | mọi loại | | Cài đặt `campaignTypeVisibility` | Màn chọn việc đọc cùng cài đặt |
| 14 | Quét lại group / page / bạn bè ngay trong form | mọi loại có data | | không | **Cần bản Desktop mới** (mục 4) |

Không đổi: Kiêm comment, Kiêm up tin, ẩn danh, chạy bằng Page, tài khoản phụ, phông nền, Reels, nhiều khung giờ, giới hạn,
nghỉ và lướt, kiểm tra trùng lặp, các ô "Cài đặt thêm" đã có và đã qua 20 vòng kiểm thử.

## 3. Tám loại chưa có trên Web

| Loại | 30 ngày | Phần form cần làm | Data lấy ở đâu trên Web | Cần Desktop? |
|---|---:|---|---|---|
| Lướt newsfeed | 378 | Thời gian lướt, like / comment theo tính chất bài, nội dung comment hoặc AI, kiểm tra tin nhắn chờ (Desktop cũng ghi "chưa hoạt động"); lặp lại (91 đang dùng) | không cần data | Không |
| Đăng fanpage | 190 | Chọn page, cách đăng (API / giao diện), nội dung (+ nâng cao), nhiều khung giờ, kiểm tra trùng | Danh sách page Desktop đã quét (`auto_account_contacts` loại `page`) | Không |
| Tìm data bằng search / trong group | 150 + 129 | ~35 ô "Cấu hình tìm kiếm" + "Điều kiện chạy" (từ khoá, AI), "Xử lý data tìm được": đẩy sang 7 loại chiến dịch + 7 loại Nhóm data, tạo chiến dịch nhận ngay trong form (form lồng) | Từ khoá gõ / tệp; group: danh sách đã quét | Không. Liên kết đẩy do hàm V608 tự ghi lúc chạy theo khoá trong `extra_settings`, Web chỉ cần ghi đúng khoá |
| Gửi tin khách inbox page | 139 | Như nhắn tin + chọn khách | Danh sách khách **chỉ có trong SQLite trên máy Desktop** | **Có**: Desktop đưa danh sách lên máy chủ (dữ liệu khách của page vào DB) |
| Nhắn tin & kết bạn UID | 93 | Chọn nhắn tin / kết bạn, "Đề xuất của Facebook", nội dung, lời mời | Dán / tệp / Sheet / Nhóm data | Nguồn quét (người comment, người like, thành viên group, bạn của profile) cần Desktop quét giúp |
| Mời vào group | 6 | Group đích (chỉ group đã tham gia), bạn bè cần mời | Danh sách đã quét | Không |
| Nhắn tin bạn bè | 6 | Nội dung tin nhắn | Danh sách bạn bè đã quét (`person`; tài khoản 70 của anh Dũng có 103 người, quét lần cuối 03/07) | Không |

DB: V696 đang chỉ cho 6 loại chạy bằng Page và 5 loại trong `web.facebook_campaign_form.actionIds`; mở thêm loại chủ yếu là
sửa danh sách cho phép, kiểm thêm luật theo loại (một tài khoản cho inbox page / mời vào group, page phải trong danh sách đã
quét). Hàm dựng `extra_settings` (WebApp `facebookCampaignForm.ts`) thêm từng loại, so với chiến dịch thật do Desktop tạo như
đã làm cho 5 loại.

## 4. Chỗ Web không thể làm y hệt và cách làm

| Desktop | Vì sao | Web |
|---|---|---|
| Quét data ngay trong form (mở trình duyệt Facebook của tài khoản) | Web không có phiên Facebook | Web gửi yêu cầu quét, app Desktop đang mở của chính nhân viên đó quét rồi ghi vào DB, form tự cập nhật. Cần bản Desktop mới. Tới lúc đó: chọn trong danh sách đã quét, ghi ngày cập nhật |
| "Chọn từ máy tính" lưu đường dẫn trên máy | Trình duyệt không có đường dẫn máy | Tải lên kho Media (đã có), trần 25 MB như hiện tại |
| Khách inbox page | Chỉ có trên máy | Desktop đưa lên máy chủ (bản Desktop mới) |
| "Load page" cho chạy bằng Page | Như quét data | Danh sách page đã quét + quét giúp như trên |

## 5. Đợt đề xuất

| Đợt | Nội dung | Phát hành |
|---|---|---|
| A | Sửa lỗi mục 0 + bài kiểm dùng hàm snapshot thật | Deploy API. Không đổi DB |
| B | Năm loại đủ như Desktop: mục 2 từ 1 đến 13 | 1 migration (Nhóm data cho tạo / sửa), deploy API + Web |
| C | Sáu loại không cần Desktop: newsfeed, fanpage, 2 loại tìm data, mời vào group, nhắn tin bạn bè, nhắn tin UID (trừ nguồn quét) | Migration mở loại, deploy API + Web |
| D | Phần cần bản Desktop mới: quét data từ Web, khách inbox page | Bản Desktop + API + Web |

Mỗi đợt kiểm như đợt 1: bộ so khoá bộ chạy đọc với chiến dịch thật, bộ chạy Desktop thật đọc bản ghi Web, kiểm thử lặp trên
giao diện tới 3 vòng sạch, thêm bài chạy hàm thật thay cho bản giả ở các chỗ đọc DB.

## 6. Câu cần anh chốt

1. Làm đợt A (sửa lỗi danh sách tài khoản) ngay rồi deploy API, trước các đợt sau? Đề xuất: có.
2. Bố cục: giữ bố cục Web gọn đã chốt 30/11 ("Ko cần y hệt, tối ưu UI") nhưng đủ mọi cài đặt Desktop, hay đổi sang bố cục y
   Desktop? Đề xuất: giữ bố cục Web, đủ tính năng.
3. Thứ tự B → C → D? Đề xuất: có (B phủ phần lớn chiến dịch đang tạo).
4. Đợt D cần bản Desktop mới: quét data theo yêu cầu từ Web, và đưa danh sách khách inbox page lên máy chủ (dữ liệu khách
   của page lưu thêm vào DB). Anh đồng ý hướng này?

## 7. Tình trạng (02/12/2026)

Anh: "Làm A,B / làm cho đến khi xong thì thôi". Câu 1–3 mục 6 lấy theo đề xuất; câu 4 (đợt D) chưa hỏi.

- **Đợt A**: API `bootstrap` đọc view `accounts` token `facebook`. WebApp PR #366 (nhánh `claude/web-facebook-campaign-form`), chưa
  merge, chưa deploy. Không đổi DB.
- **Đợt B**: đủ 13 mục của mục 2 cho 5 loại (bảng ở WebApp `docs/WEB_FACEBOOK_CAMPAIGN_FORM.md` mục "Đợt B"), cùng PR #366.
  DB: [V707](../migrations/migration_v707_web_facebook_form_data_group.sql) (tạo / sửa chiến dịch Nhóm data qua 3 hàm
  `aka_agent_control_facebook_campaign_*`, gắn nguồn trong cùng giao dịch bằng `aka_agent_bind_campaign_data_group_source`),
  viết là V705, đổi số 02/12 vì sổ production đã có `migration_v705_zalo_server_release_fly_bound_orgs` và V706 của phiên khác
  (bản gỡ cũ xoá dòng sổ `migration_v705_%` sẽ xoá nhầm dòng đó; `test_v707.sh` kiểm bản gỡ chỉ xoá dòng của mình); **chưa apply**; phải apply trước khi deploy API (API thiếu V707 thì tạm dừng chiến dịch Nhóm data vừa tạo và báo lỗi).
  Kiểm `bash scripts/web-facebook-form/test_v707.sh`.
- Kiểm thử lặp đợt B qua bộ chạy Desktop thật: WebApp `scripts/facebook-form-fuzz/round-b.sh` (form ngẫu nhiên → hàm dựng →
  V696 + V707 trên Postgres cục bộ qua `test_v707.sh` `BUILDER_CASES` / `DUMP_ROWS` → `scripts/web-facebook-form/fuzz-b-runner-check.cjs`:
  `buildVariablesV2` ở 4 vị trí data, xoay link nguồn, `handleCampaignRepeatAfterCompletion`, `handleRerunAfterCompletion`).
  Vòng 1–5 sạch, 618–1.006 chiến dịch / vòng; 9 kiểu sửa sai cố ý trên hàng DB đều bị bắt. Bộ kiểm cần htmlparser2 thật
  (container cloud chưa cài: `HTMLPARSER2=<thư mục gói>`), không thì nội dung định dạng ra rỗng.
- Chưa làm: "aka Cài đặt" cho khối Facebook trên Web, đợt C / D; Desktop hiện nháp Facebook tạo trên Web chỉ phần tóm tắt.
- Thứ tự đưa lên: apply V707 → deploy API → deploy Web (cùng V696 đã apply 01/12, công tắc `web.facebook_campaign_form` vẫn `off`).
