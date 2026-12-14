# Bộ lọc và sắp xếp danh sách tài khoản, danh sách chiến dịch (Desktop)

Phương án (14/12/2026); anh bảo code cùng ngày, **đã code Desktop; V785 đã apply production 18:21 VN 14/12/2026, tình trạng ở mục 9**. Yêu cầu của anh: lưu bộ lọc cuối của danh sách tài khoản, thêm sắp xếp cho hai danh sách,
bộ lọc dạng ô chọn, sắp xếp dạng ô chọn; sắp xếp mặc định của tài khoản theo nền tảng → trạng thái → ngày gần nhất;
chiến dịch sắp theo mặc định / ngày tạo / ngày chạy / ngày cập nhật, mỗi ngày có gần nhất / cũ nhất.

Anh chốt 7 câu ngày 14/12/2026 (mục 8), các mục dưới đã sửa theo câu trả lời. Chữ hiển thị cho khách (mục 6) vẫn là bản nháp, chờ anh duyệt.

Bản thiết kế (14/12/2026, chờ duyệt): https://claude.ai/artifact/36Q6DpUEnr7eYgrdNb427j (trang Chiến dịch, 3 trạng thái cột tài khoản, 3 trạng thái danh sách chiến dịch; bấm thử được, dữ liệu mẫu).
Bản chép các tệp thiết kế trong repo: [docs/design/account-campaign-list-sort/](design/account-campaign-list-sort/README.md). Thân RPC `aka_agent_desktop_campaign_page` đọc từ production 14/12 (md5 `3a16a880…`, owner, ACL, config) để dựng migration: [scripts/fixtures/campaign-list-sort/live-20261214.json](../scripts/fixtures/campaign-list-sort/live-20261214.json).
Chữ có trong bản thiết kế mà chưa có ở mục 6: "Lọc tài khoản", "Xong", "Có máy gửi", "Chưa có máy gửi", "Lọc theo {cột}".

## 1. Hiện trạng (đọc code `dev_3` `871b666` và DB production 14/12/2026, chỉ đọc)

### Danh sách tài khoản

- Là cột bên trái của trang Chiến dịch ([AccountPanel.tsx](../src/renderer/src/components/CampaignPanels/AccountPanel.tsx)).
  App tải hết tài khoản một lần (nhiều nhất 51 tài khoản / nhân viên, trung vị 3, p99 15), nên lọc và sắp đều làm ngay trên máy, không cần thêm lượt đọc DB.
- Bộ lọc có 2 ô chọn: "Đăng nhập" (danh sách lấy từ dữ liệu, gồm chữ nào có trong `login_status`) và "Trạng thái chạy"
  (Sẵn sàng chạy / Đang chạy / Tạm dừng / Vô hiệu hóa). Không lưu: mở lại app là về "Tất cả".
- Gom nhóm theo loại, thứ tự cố định `ACCOUNT_TYPE_GROUP_ORDER`: Facebook, Zalo mã QR, Zalo trình duyệt, Zalo Server, Email, SMS, TikTok,
  rồi Website theo trang (Batdongsan, Nhà Tốt, Alonhadat, Cafeland, Guland, Mua Bán), Website chung.
  Trong nhóm: theo ngày tạo mới nhất (thứ tự của danh sách DB trả về). Không xét trạng thái.
- Thẻ tài khoản không hiện ngày nào.
- Bảng `auto_accounts` không có cột "hoạt động gần nhất": chỉ có `created_at`, `updated_at` (đổi mỗi lần đổi trạng thái chạy, đổi đăng nhập, sửa tài khoản),
  các mốc phiên Zalo / Email, mốc máy SMS.
- Tài khoản SMS: `login_status` luôn là "chưa đăng nhập" (2.626 / 2.626 tài khoản), chỉ 72 tài khoản có máy gửi SMS.
  Phần lớn là tài khoản SMS app tự tạo cho mỗi nhân viên (V731). Không xếp SMS theo `login_status` được.
- Phân bố trạng thái toàn hệ thống: chờ xử lý + đã đăng nhập 4.567, chờ xử lý + chưa đăng nhập 4.508 (gồm ~2.550 SMS không máy),
  đang chạy 352, tạm dừng 84, checkpoint 34, vô hiệu hóa 37.

### Danh sách chiến dịch

- Phân trang trên DB (100 chiến dịch / trang) bằng RPC `aka_agent_desktop_campaign_page`, nên sắp xếp phải làm trong RPC.
  Nhiều nhất 1.180 chiến dịch / nhân viên (p99 197).
- Thứ tự hiện tại (production 14/12, md5 `pg_get_functiondef` `3a16a880…`): theo trạng thái đang chạy → chờ xử lý → tạm dừng → hoàn thành,
  rồi theo thời điểm giảm dần (chờ / đang chạy: lịch gửi; tạm dừng / hoàn thành: lần chạy gần nhất, chưa chạy thì lịch gửi).
  Bản nháp chen vào nhóm "chờ xử lý" theo lịch gửi.
- Bộ lọc: tìm tên, Thời gian (mặc định 7 ngày, **lọc theo lịch gửi** `schedule`), Trạng thái, Tài khoản, Nền tảng, Loại. Không lưu.
- Cột ngày trên bảng là "Ngày gửi" (lịch gửi). Cột Trạng thái có dòng "Cập nhật …" (`updated_at`).
- Ý nghĩa các cột ngày của `auto_campaigns`:
  - `created_at`: lúc tạo.
  - `last_run_at`: giờ của kết quả gần nhất (trigger `aka_agent_touch_campaign_last_run_at` chạy mỗi khi ghi một dòng lịch sử hành động).
  - `updated_at`: cũng tăng mỗi khi ghi kết quả và mỗi dòng tiến trình, ngoài ra khi sửa, tạm dừng, đổi trạng thái.
    Vì vậy với chiến dịch đang chạy, "Ngày cập nhật" gần như trùng "Ngày chạy"; khác nhau chủ yếu ở chiến dịch vừa sửa / vừa tạm dừng mà chưa chạy.
  - `schedule`: lịch gửi kế tiếp.
  - Không có cột "lần khách sửa cấu hình gần nhất".

## 2. Tài khoản

### 2.1 Sắp xếp mặc định

Thứ tự nhóm nền tảng (thay `ACCOUNT_TYPE_GROUP_ORDER`):

1. Zalo (giữ 3 nhóm con liền nhau: mã QR, trình duyệt, Server; anh chốt câu 3)
2. Facebook
3. SMS
4. Email
5. BĐS: tài khoản Website theo trang đăng tin (giữ nhóm con theo trang: Batdongsan, Nhà Tốt, Alonhadat, Cafeland, Guland, Mua Bán; giữ dòng nhắc "trang chưa có tài khoản"; câu 3 anh không nêu riêng BĐS, em giữ theo đề xuất)
6. Web: Website chung (quét data)
7. TikTok (anh chưa nêu; chỉ tổ chức bật TikTok mới có, đặt cuối)

Trong mỗi nhóm, xếp theo bậc trạng thái rồi theo ngày:

| Bậc | Gồm | Ghi chú |
|---|---|---|
| 1. Đã đăng nhập, đang chạy | `status` = đang chạy, hoặc đang chạy "Làm giàu lịch sử Web" (Facebook) | như ô lọc "Đang chạy" hiện nay |
| 2. Đã đăng nhập, chờ chạy | `status` = chờ xử lý | |
| 3. Đã đăng nhập, tạm dừng | `status` = tạm dừng | |
| 4. Đã đăng nhập, khác | trạng thái chạy khác (hiện DB không có, để phòng giá trị mới) | |
| 5. Checkpoint | `login_status` = checkpoint | đứng đầu phần chưa đăng nhập vì khách phải xử lý trước (anh chốt câu 4) |
| 6. Chưa đăng nhập | còn lại | |
| 7. Vô hiệu hóa | `is_active` = false | luôn cuối, bất kể đăng nhập |

"Đã đăng nhập" xét theo loại:
- Facebook / Zalo / Email / Website theo trang / TikTok: `login_status` = đã đăng nhập.
- SMS: có máy gửi SMS (`mobile_device_id`), vì `login_status` của SMS luôn là "chưa đăng nhập".
- Website chung: luôn tính là đã đăng nhập (thẻ đang ghi "Không cần đăng nhập").

Cùng bậc thì "ngày gần nhất": lần hoạt động gần nhất, tài khoản chưa chạy lần nào thì lấy ngày tạo; bằng nhau thì id lớn trước.
Nghĩa là tài khoản vừa tạo đứng gần đầu bậc của nó, tài khoản lâu không chạy chìm xuống.

### 2.2 Bộ lọc (ô chọn)

Gộp vào một nút "Lọc" mở form nhỏ gồm các ô chọn (anh chốt câu 2), vì cột tài khoản hẹp (hiện 2 ô đã chiếm hết một dòng).
Form mở ngay dưới nút, đổi ô nào áp dụng ngay, có nút "Bỏ lọc"; bấm ra ngoài hoặc Esc thì đóng form, đóng form không bỏ lọc.
Nút "Lọc" hiện số điều kiện đang bật, ví dụ "Lọc (2)".

| Ô | Lựa chọn | Khác hiện nay |
|---|---|---|
| Nền tảng (mới) | Tất cả, Zalo, Facebook, SMS, Email, BĐS, Web, TikTok | chỉ hiện loại khách đang có |
| Đăng nhập | Tất cả, Đã đăng nhập, Chưa đăng nhập, Checkpoint | danh sách cố định thay vì lấy từ dữ liệu; SMS theo có máy / chưa có máy; Website chung luôn "Đã đăng nhập" |
| Trạng thái chạy | Tất cả, Đang chạy, Chờ chạy, Tạm dừng, Vô hiệu hóa, Bị hạn chế hành động (mới) | "Sẵn sàng chạy" đổi thành "Chờ chạy" cho khớp chữ anh dùng; "Bị hạn chế hành động" lọc theo nhãn đang hiện trên thẻ |
| Nhóm tài khoản (mới) | Tất cả, từng nhóm | chỉ hiện khi khách có nhóm tài khoản |

Mỗi lựa chọn kèm số tài khoản, ví dụ "Đang chạy (3)", để khách biết lọc ra gì trước khi chọn.

Bổ sung một ô tìm theo tên tài khoản / tên Zalo / SĐT Zalo ở đầu cột (không lưu lại, như ô tìm chiến dịch).

Khi đang lọc, dưới thanh công cụ hiện "Đang lọc · 8/30 tài khoản · Bỏ lọc". Cần dòng này vì bộ lọc được lưu (mục 2.4):
mở lại app mà không thấy tài khoản, khách dễ nghĩ tài khoản bị mất.

### 2.3 Sắp xếp (ô chọn)

Theo ý "Trạng thái + mốc thời gian": mọi lựa chọn đều giữ gom theo nền tảng và bậc trạng thái của mục 2.1, ô chọn chỉ đổi mốc xếp trong cùng bậc.
Như vậy bố cục danh sách không nhảy lung tung khi đổi cách xếp.

| Lựa chọn | Trong cùng bậc xếp theo |
|---|---|
| Hoạt động gần nhất (mặc định) | lần hoạt động gần nhất, chưa chạy thì ngày tạo, mới trước |
| Hoạt động lâu nhất (bổ sung) | ngược lại: tài khoản lâu không chạy lên trước (để tìm tài khoản bỏ quên) |
| Tạo gần nhất | ngày tạo, mới trước |
| Tạo cũ nhất (bổ sung) | ngày tạo, cũ trước |
| Tên A → Z (bổ sung) | tên tài khoản, không phân biệt dấu |

Khi chọn mốc thời gian vẫn giữ gom nền tảng và bậc trạng thái, không chuyển sang danh sách phẳng (phần sau câu 2 anh không nêu riêng, em giữ theo đề xuất).

Khi xếp theo hoạt động hoặc ngày tạo, thẻ tài khoản thêm một dòng nhỏ ghi mốc đang xếp: "Chạy 5 phút trước" / "Chạy 12/12" / "Chưa chạy" / "Tạo 03/11/2026",
không thì khách không hiểu vì sao tài khoản đứng ở vị trí đó.

### 2.4 Lưu bộ lọc cuối

- Lưu bộ lọc và cách sắp ngay khi khách đổi, vào `localStorage` khóa `aka.accountListView.v1:<tổ chức>:<nhân viên>` (cùng kiểu khóa đang dùng, ví dụ `aka.campaignImportDuplicates.v1`).
  Mỗi tài khoản đăng nhập app trên một máy có lựa chọn riêng; đổi máy thì về mặc định (không lưu lên DB, không thêm lượt ghi).
- Không lưu ô tìm.
- Lúc đọc lại: giá trị lạ hoặc hỏng thì bỏ, về mặc định; nhóm tài khoản đã xóa thì bỏ điều kiện đó.
- "Bỏ lọc" xóa bộ lọc đã lưu, giữ cách sắp.

### 2.5 "Hoạt động gần nhất" lấy từ đâu

Anh chốt câu 1: **lần chạy chiến dịch gần nhất của tài khoản** = `max(last_run_at)` của các chiến dịch chưa xóa có tài khoản chính là tài khoản đó.
`last_run_at` là giờ của kết quả gần nhất nên đúng nghĩa "lần cuối tài khoản làm việc".

- Lấy kèm trong RPC trang chiến dịch đang có (trường mới `accountActivity: [{ accountId, lastRunAt }]`), vì cột tài khoản nằm cùng trang Chiến dịch
  và app đã gọi RPC này mỗi 30 giây; không thêm lượt gọi mới, không thêm vòng hẹn giờ.
- Đo 14/12 qua chỉ mục có sẵn `idx_auto_campaigns_last_run_at (staff_id, last_run_at) WHERE is_delete = false`:
  nhân viên nhiều chiến dịch nhất (1.176 chiến dịch) mất 9,9 ms / 1.186 khối; trung vị 5 chiến dịch / nhân viên nên gần như không tốn gì.
- Không tính: chiến dịch đã xóa, lần đăng nhập, lần quét data, lần chạy bằng vai tài khoản phụ.
- Không chọn `updated_at` của tài khoản: nó đổi cả khi AutoCheck đổi trạng thái đăng nhập hay khách sửa tên, nên không phải "hoạt động".
- Không chọn `max(created_at)` của lịch sử hành động: bảng 35 GB, chỉ mục theo tài khoản đều kèm mã thao tác ở giữa, phải quét theo từng thao tác.
- DB chưa có bản mới thì app ẩn hai lựa chọn "Hoạt động…" và mặc định dùng ngày tạo (như hôm nay trong mỗi bậc).

## 3. Chiến dịch

### 3.1 Sắp xếp

Một ô chọn "Sắp xếp" và một nút chiều (↓ Gần nhất / ↑ Cũ nhất) đứng đầu thanh lọc, trước ô tìm chiến dịch (anh chốt 14/12 khi xem bản thiết kế). Nút chiều ẩn khi chọn "Mặc định".
Đổi cách sắp hoặc chiều thì về trang 1.

| Lựa chọn | Cột | Ghi chú |
|---|---|---|
| Mặc định | như hiện tại | trạng thái rồi thời điểm, không đổi gì |
| Ngày tạo | `created_at` | |
| Ngày chạy | `last_run_at` (lần chạy gần nhất) | chiến dịch chưa chạy lần nào luôn đứng cuối, cả khi chọn "Cũ nhất" |
| Ngày cập nhật | `updated_at` | khớp dòng "Cập nhật …" đang hiện ở cột Trạng thái; xem lưu ý ở mục 1 |
| Lịch gửi (bổ sung) | `schedule` | "Sớm nhất" trước: xem chiến dịch sắp chạy; khớp cột "Ngày gửi" |
| Tên (bổ sung) | tên không dấu, chữ thường | A → Z / Z → A |

Các lựa chọn khác "Mặc định" xếp thuần theo ngày, không xét trạng thái (muốn xem riêng đang chạy thì dùng ô lọc Trạng thái).
Cùng ngày thì id lớn trước. Bản nháp: Ngày tạo / Ngày cập nhật theo giờ lưu nháp, Lịch gửi theo lịch của nháp, Ngày chạy thì đứng cuối.

Không làm: xếp theo tiến độ (đã gửi / tổng) hay theo số thành công. Số này đếm sau khi đã chọn trang 100 chiến dịch, muốn xếp thì phải đếm cho mọi chiến dịch trước, đắt.

### 3.2 Ô "Thời gian" lọc theo ngày nào

Hiện ô "Thời gian" lọc theo lịch gửi. Khi khách chọn "Ngày tạo · Cũ nhất" mà ô Thời gian vẫn là "7 ngày" theo lịch gửi, kết quả rất khó hiểu
(chiến dịch tạo từ tháng trước nhưng lịch gửi tuần này vẫn hiện, chiến dịch tạo hôm qua mà lịch gửi đã cũ lại không hiện).

Anh chốt câu 5: ô Thời gian lọc theo đúng ngày đang sắp (Mặc định, Lịch gửi và Tên: lịch gửi; Ngày tạo: ngày tạo; Ngày chạy: lần chạy gần nhất; Ngày cập nhật: ngày cập nhật),
nút ghi rõ "Ngày tạo · 7 ngày".

- Đổi cách sắp giữ nguyên khoảng thời gian đang chọn, chỉ đổi cột ngày được lọc.
- Lọc theo Ngày chạy (khác "Tất cả") thì chiến dịch chưa chạy lần nào không hiện.
- Bản nháp: Ngày tạo và Ngày cập nhật dùng giờ lưu nháp (nháp không có ngày tạo riêng); lọc theo Ngày chạy thì nháp không hiện.
- Giữ luật cũ của ô Thời gian cho mọi cột: ngày "đến" tính tới hết ngày hôm sau (RPC hiện cộng 2 ngày cho `dateTo`),
  để "7 ngày" theo lịch gửi vẫn thấy chiến dịch hẹn ngày mai như hôm nay.
- Bộ lọc không lưu mà cách sắp có lưu (câu 6): mở lại app thì ô Thời gian về "7 ngày" của ngày đang sắp. Ví dụ đang xếp "Ngày tạo · Cũ nhất"
  thì thấy chiến dịch tạo trong 7 ngày qua, cũ trước; muốn xem cũ hơn thì chọn "Tất cả" hoặc khoảng khác. Nhãn "Ngày tạo · 7 ngày" cho khách biết đang lọc gì.

### 3.3 Cột ngày đổi theo cách sắp

Cột cuối "Ngày gửi" đổi tiêu đề và giá trị theo cách sắp: "Ngày tạo" / "Chạy gần nhất" / "Cập nhật" / "Ngày gửi". Rê chuột vẫn thấy lịch gửi như cũ.
Dữ liệu đã có sẵn trong mỗi dòng (`createdAt`, `lastRunAt`, `updatedAt`), không đọc thêm.

### 3.4 Lưu lựa chọn

Anh chốt câu 6: chỉ lưu cách sắp (cột + chiều), khóa `aka.campaignListView.v1:<tổ chức>:<nhân viên>`, ghi ngay khi khách đổi.
Đọc lại gặp giá trị lạ hoặc hỏng thì về "Mặc định".
Bộ lọc (Thời gian, Trạng thái, Tài khoản, Nền tảng, Loại), ô tìm, "Lọc theo tài khoản" mở từ menu chuột phải của tài khoản, trang đang xem: như hôm nay, mở lại app là về mặc định.
Không làm nút "Bỏ lọc" cho chiến dịch: em đề xuất nút này vì bộ lọc được lưu, nay không lưu nên không cần.

## 4. Tóm tắt các tùy chọn em bổ sung

- Tài khoản: lọc Nền tảng, lọc Nhóm tài khoản, lọc "Bị hạn chế hành động", số đếm trong từng lựa chọn, ô tìm tên / Zalo,
  sắp "Hoạt động lâu nhất", "Tạo cũ nhất", "Tên A → Z", dòng mốc thời gian trên thẻ, dòng "Đang lọc · Bỏ lọc".
- Chiến dịch: sắp theo Lịch gửi và Tên, cột ngày đổi theo cách sắp, ô Thời gian lọc theo ngày đang sắp.
  Bỏ sau khi anh chốt: lưu bộ lọc chiến dịch, nút "Bỏ lọc" của chiến dịch.

## 5. Kỹ thuật

### Phần tài khoản (chỉ giao diện, trừ trường `accountActivity`)

- File mới `src/shared/accountListView.ts` (hàm thuần, dễ kiểm): nhóm nền tảng, bậc trạng thái, hàm so sánh, đọc / ghi lựa chọn đã lưu.
- [AccountPanel.tsx](../src/renderer/src/components/CampaignPanels/AccountPanel.tsx): thay 2 ô chọn bằng nút "Lọc" + ô "Sắp xếp" + ô tìm; `accountTypeGroups` dùng thứ tự mới và hàm so sánh mới; thêm dòng mốc thời gian trên thẻ.
- `accountActivity` đọc từ `campaignPage` trong `campaignStore` (AccountPanel đã đọc `campaignPage.runningCampaigns` theo cách này).
- Không đổi IPC, không đổi bộ lập lịch, không đổi cách tải tài khoản.

### Phần chiến dịch

- `DesktopCampaignFilters` thêm `sort?: { by: 'default' | 'created' | 'last_run' | 'updated' | 'schedule' | 'name'; dir: 'desc' | 'asc' }`;
  `validateFilters` ([desktopUiRepository.ts](../src/main/data/repositories/desktopUiRepository.ts)) chỉ nhận giá trị trong danh sách.
- Mỗi bản nháp gửi kèm `updatedAt` trong mốc nháp.
- [CampaignPanel.tsx](../src/renderer/src/components/CampaignPanels/CampaignPanel.tsx): ô Sắp xếp + nút chiều, nhãn ô Thời gian, cột ngày, lưu cách sắp.

### Một migration DB (sửa `aka_agent_desktop_campaign_page`)

- `CREATE OR REPLACE` dựng từ thân production (md5 `pg_get_functiondef` `3a16a880…`), kiểm md5 trước / sau, quyền và thuộc tính giữ nguyên.
- `scoped` thêm `created_at`, `updated_at`, `last_run_at`, tên không dấu; `ORDER BY` của trang và của `order` chọn theo `p_filters->'sort'`
  (giá trị lạ hoặc không gửi thì như hiện tại); ô Thời gian đổi cột theo `sort` (câu 5), giữ luật cộng thêm ngày của `dateTo` cho mọi cột.
- Kết quả thêm `sort` (cách sắp đã áp, để app biết DB đã hỗ trợ) và `accountActivity`.
- Không gửi `sort` thì kết quả phải giống hệt bản hiện tại từng byte: bài kiểm chạy bản cũ và bản mới trên cùng dữ liệu rồi so.
- Chi phí: sắp xếp trên tập chiến dịch đã đọc sẵn (≤ 1.180 dòng) không đáng kể; `accountActivity` thêm một lượt đọc chiến dịch của nhân viên (mục 2.5).
- Thay thân hàm làm PostgREST nạp lại schema ⇒ apply ngoài giờ làm việc theo quy tắc anh chốt 03/12, gộp cùng migration khác nếu có.
- Số migration chọn lúc code (kiểm sổ production và mọi nhánh ngay trước khi apply).

### Tương thích

| | DB cũ | DB mới |
|---|---|---|
| App cũ | như hôm nay | như hôm nay: app cũ không gửi `sort`, bỏ qua trường mới |
| App mới | ô Sắp xếp chiến dịch khóa kèm câu "Cần cập nhật máy chủ" (vì kết quả không có `sort`); ẩn "Hoạt động…" ở tài khoản; mọi phần còn lại dùng được | đủ |

Web / iOS không đổi trong đợt này (anh chốt câu 7: làm Desktop trước). Khi làm Web / iOS: danh sách chiến dịch của Web đọc qua API Web,
không qua RPC này, nên phải sửa phía API; luật nhóm / bậc / so sánh của tài khoản dùng lại được nếu chép `src/shared/accountListView.ts` sang WebApp.

## 6. Chữ hiển thị cho khách (bản nháp, chờ duyệt)

- Tài khoản: "Lọc", "Lọc (N)", "Nền tảng", "Đăng nhập", "Trạng thái chạy", "Nhóm tài khoản", "Đã đăng nhập", "Chưa đăng nhập", "Checkpoint",
  "Đang chạy", "Chờ chạy", "Tạm dừng", "Vô hiệu hóa", "Bị hạn chế hành động", "Bỏ lọc", "Đang lọc · {n}/{tổng} tài khoản",
  "Tìm tài khoản", "Sắp xếp", "Hoạt động gần nhất", "Hoạt động lâu nhất", "Tạo gần nhất", "Tạo cũ nhất", "Tên A → Z",
  "Chạy {x} trước", "Chưa chạy", "Tạo {ngày}".
- Chiến dịch: "Sắp xếp", "Mặc định", "Ngày tạo", "Ngày chạy", "Ngày cập nhật", "Lịch gửi", "Tên", "Gần nhất", "Cũ nhất", "Sớm nhất", "Muộn nhất",
  "A → Z", "Z → A", "{Ngày tạo} · {7 ngày}", "Chạy gần nhất", "Cần cập nhật máy chủ để sắp xếp chiến dịch".

## 7. Kiểm thử và thứ tự đưa lên

Kiểm thử:
- `scripts/account-list-view-smoke.cjs`: bậc trạng thái và nhóm nền tảng trên mẫu đủ loại (SMS có / không máy, Website chung, checkpoint, vô hiệu hóa, đang làm giàu lịch sử Web, bị hạn chế), đọc lựa chọn đã lưu hỏng / cũ.
- `scripts/run-account-list-view-ui-smoke.cjs`: AccountPanel thật + IPC giả trên Chromium: lọc, đổi cách sắp, mở lại giữ lựa chọn, Bỏ lọc, DB cũ thì ẩn "Hoạt động…".
- Bài kiểm migration trên PG17: từng cách sắp và chiều, chiến dịch chưa chạy, bản nháp, ô Thời gian theo từng cột (gồm luật cộng ngày của `dateTo`), không gửi `sort` thì giống hệt bản cũ, `accountActivity` đúng với chiến dịch đã xóa / tài khoản phụ, quyền không đổi.
- Bài giao diện danh sách chiến dịch với IPC giả: ô Sắp xếp, nút chiều, về trang 1, cột ngày, nhãn ô Thời gian, mở lại giữ cách sắp mà bộ lọc về mặc định, DB cũ thì khóa ô.

Thứ tự: apply migration ngoài giờ → build Desktop. Phần tài khoản không cần DB cũng có thể phát hành trước nếu anh muốn (khi đó chưa có "Hoạt động…").

## 8. Anh đã chốt (14/12/2026)

| Câu | Chốt |
|---|---|
| 1 | "Hoạt động gần nhất" của tài khoản = lần chạy chiến dịch gần nhất, không tính đăng nhập, quét data, chiến dịch đã xóa, chạy bằng vai tài khoản phụ. |
| 2 | Bộ lọc tài khoản gộp vào nút "Lọc" mở form nhỏ. Phần "xếp theo mốc thời gian có giữ gom nền tảng + bậc trạng thái không" anh không nêu riêng: em giữ theo đề xuất (giữ). |
| 3 | Zalo giữ 3 nhóm con (mã QR / trình duyệt / Server). BĐS anh không nêu riêng: em giữ nhóm con theo trang như đề xuất. |
| 4 | Checkpoint đứng đầu phần chưa đăng nhập. |
| 5 | Ô "Thời gian" của chiến dịch lọc theo đúng ngày đang sắp. |
| 6 | Chiến dịch chỉ lưu cách sắp, không lưu bộ lọc. Tài khoản vẫn lưu cả bộ lọc lẫn cách sắp theo yêu cầu ban đầu. |
| 7 | Làm Desktop trước, Web / iOS sau. |

Còn chờ: anh duyệt chữ hiển thị cho khách (mục 6).

## 9. Tình trạng code (14/12/2026)

Anh: "bạn hãy thực thi code theo phương án và thiết kế". Nhánh `claude/dazzling-hopper-ecx8kc`, [PR #1016](https://github.com/aligoinc/akaAgent/pull/1016) vào `dev_3` mở 14/12/2026 (đã gộp `dev_3`), đã merge `dev_3` 14/12/2026 theo yêu cầu (`661f2296`), chưa build Desktop.

- **V785 đã apply akachat 18:21:12 VN 14/12/2026** theo yêu cầu ("Có / Áp đi"; sổ `20261214112112`, không apply lại;
  [biên nhận](../migrations/snapshots/desktop-campaign-page-sort-v785/apply-receipt.json): thân hàm `ad2f8b29…`, chủ / quyền / cấu hình giữ nguyên,
  PostgREST nạp lại schema 4,1 giây, phút apply 0 lỗi 5xx / 503, 74 request chậm quá 1 giây, hàm trang chiến dịch 206 lượt gọi 0 lỗi;
  sổ lưu nguyên văn file trừ ký tự xuống dòng cuối, md5 `45248334…`). App Desktop đang cài không gửi `sort` nên kết quả như cũ;
  ô Sắp xếp chỉ có khi phát hành bản Desktop của nhánh này. ([migration](../migrations/migration_v785_desktop_campaign_page_sort.sql), [gỡ](../migrations/rollback_v785_desktop_campaign_page_sort.sql),
  sinh bằng `node scripts/build-v785-sql.cjs`, `--check` so tệp): thay thân `aka_agent_desktop_campaign_page` từ bản production đọc 14/12
  (md5 `pg_get_functiondef` `3a16a880…` → `ad2f8b29…`), kiểm md5 trước / sau, chủ / quyền / SECURITY DEFINER / STABLE / `search_path` /
  `statement_timeout=60s` giữ nguyên; sổ đã có V785 thì dừng. Thay thân hàm làm PostgREST nạp lại schema ⇒ gỡ cũng phải làm ngoài giờ.
- Câu "Hoạt động gần nhất lấy kèm RPC hay app đọc thêm một lượt" anh chưa trả lời: em làm theo đề xuất của phương án (trả `accountActivity`
  kèm trang chiến dịch, không thêm lượt đọc). Bỏ được dễ: xoá khối `accountActivity` trong bộ sinh, cột tài khoản tự ẩn "Hoạt động…".
- Tài khoản: [accountListView.ts](../src/shared/accountListView.ts) (luật), [AccountPanel.tsx](../src/renderer/src/components/CampaignPanels/AccountPanel.tsx)
  (ô tìm, nút "Lọc", ô "Sắp xếp", dòng mốc trên thẻ), lưu `localStorage` `aka.accountListView.v1:<tổ chức>:<nhân viên>`.
- Chiến dịch: [campaignListSort.ts](../src/shared/campaignListSort.ts) (chữ, chiều mặc định, cột ngày, đọc / ghi), [CampaignPanel.tsx](../src/renderer/src/components/CampaignPanels/CampaignPanel.tsx)
  (ô Sắp xếp trước ô tìm, nút chiều, ô Thời gian "Lọc theo {cột}", cột ngày, câu "Cần cập nhật máy chủ…" khi DB cũ), lưu `aka.campaignListView.v1:<tổ chức>:<nhân viên>`;
  [desktopUiRepository.ts](../src/main/data/repositories/desktopUiRepository.ts) kiểm `sort`, gửi giờ lưu / tên nháp, chuyển `sort` + `accountActivity` về renderer.
- Thứ tự nhóm tài khoản đổi (Zalo đầu): bài kiểm cũ `scripts/listing-post/run-account-sites-ui-smoke.cjs` đã sửa theo.

Kiểm (14/12, đều đạt):
- `node scripts/account-list-view-smoke.cjs` 11/11.
- `node scripts/campaign-list-sort-v785-smoke.cjs` 34/34 (PG16, cụm tạm, chạy bằng root thì tự `su postgres`): thân cũ dựng ra đúng md5 production;
  app mới gọi thân cũ (gửi `sort`, nháp có giờ lưu / tên) ra giống hệt không gửi; không gửi `sort` thì 32 lời gọi giống hệt bản cũ từng byte;
  12 cách sắp × chiều đúng mô hình JS độc lập qua đủ trang; ô Thời gian theo cột; chọn nhiều không đổi; `accountActivity`; 1.200 chiến dịch ~7–10 ms; gỡ trả đúng thân cũ.
- `node scripts/run-account-list-view-ui-smoke.cjs` 11/11, `node scripts/run-campaign-list-sort-ui-smoke.cjs` 12/12 (Chromium của Playwright, IPC giả;
  `ACCOUNT_UI_SHOTS` / `SORT_UI_SHOTS=<thư mục>` để chụp).
- Không hỏng thêm: `listing-post/run-account-sites-ui-smoke.cjs` 9/9, `listing-post/run-campaign-list-ui-smoke.cjs` 5/5, `run-campaign-result-actions-ui-smoke.cjs` 12/12;
  `run-campaign-pending-reason-ui-smoke.cjs` hỏng ở bước chụp màn hình cửa sổ ẩn y như bản trước khi sửa; `run-campaign-engagement-ui-smoke.cjs`,
  `run-campaign-run-report-ui-smoke.cjs` hỏng sẵn (bản giả `xlsx` thiếu `SSF`).
- Hai typecheck sạch, `NODE_OPTIONS=--max-old-space-size=8192 npm run build` đạt.

Kiểm thêm (anh: "Kiểm thử - cả trên giao diện", 14/12, đều đạt):
- Chạy thử V785 trên dữ liệu thật production, không apply: `node scripts/campaign-list-sort-v785-prod-dryrun.cjs <same|sort|activity|time>` in câu SQL
  dựng thân mới thành hàm `pg_temp` trong giao dịch REPEATABLE READ, gọi cả thân production lẫn thân mới trên nhân viên thật rồi ROLLBACK
  (không ghi bảng, không đổi hàm, không nạp lại schema). Kết quả: `same` 33 nhân viên / 495 lời gọi không gửi `sort` giống hệt thân cũ;
  `sort` 75.504 dòng qua 12 cách sắp × chiều, không trùng / sót / sai thứ tự, "Mặc định" bằng thứ tự cũ, ô Thời gian khớp; `accountActivity` khớp
  cách tính độc lập; thời gian thân mới ≈ thân cũ (sắp theo Tên chậm hơn 1,5–2 lần, vẫn ≤ 40 ms).
- Giao diện nối DB thật: `LC_ALL=C node scripts/run-campaign-list-sort-db-ui-smoke.cjs [--seed N] [--walk 60]` (trang Chiến dịch thật + cột tài khoản
  trên Chromium; mỗi lần đọc trang đi qua mã thật của `desktopUiRepository.ts` rồi hàm SQL thật trên PostgreSQL cục bộ dưới vai `aka_agent_desktop`;
  280 chiến dịch có trùng giờ / trùng tên / chưa chạy / tài khoản phụ / đã xoá, 5 bản nháp gồm loại bị ẩn): thân production → apply V785 → gỡ, so mô hình JS
  độc lập sau mỗi bước (thứ tự id repository trả, dòng trên bảng + cột ngày, phân trang, bộ lọc gửi đi, cột tài khoản). Hạt giống 1–4 và 785,
  mỗi lượt 70 bước ngẫu nhiên: 10/10 nhóm đạt, ~150 lần so mô hình mỗi lượt, không lỗi trang. Làm hỏng cố ý để kiểm chính bài kiểm:
  đảo thứ tự id khi trùng giờ trong SQL (`DB_UI_MUTANT=sql-tie`) và cho nháp dùng lịch gửi khi sắp theo Ngày tạo đều bị bắt.
  Thư viện cụm PG dùng chung: `scripts/campaign-list-sort-pg.cjs`.
- Hành vi có sẵn từ trước (không do tính năng này, không sửa): còn bản nháp của loại bị ẩn (ví dụ email) mà danh sách ra 0 dòng thì bảng hiện khung
  rỗng thay vì câu "Không có chiến dịch phù hợp bộ lọc", vì phía máy vẫn đếm nháp đó.

Chưa làm: chạy trên Electron thật với DB thật, Web / iOS (câu 7), anh duyệt chữ cho khách (mục 6).

