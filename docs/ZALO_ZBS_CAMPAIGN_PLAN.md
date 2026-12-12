# Chiến dịch "Zalo - ZBS - Gửi tin nhắn": phương án (bản nháp, chờ anh duyệt)

Viết 12/12/2026. Chưa code, chưa đổi gì trên DB. Tài liệu Zalo đọc ngày 12/12/2026 (danh sách trang ở Phụ lục C). Phần hiện trạng đọc từ code `akaAgent`, `akaAgentWebApp` và DB production (chỉ đọc). Chưa gọi thử API nào của Zalo vì chưa có OA, Zalo App và tài khoản ZBS để thử: các chỗ chưa kiểm được em ghi rõ ở mục 1.11.

Bổ sung cùng ngày (anh hỏi phương án đã đủ trang kết nối OA, trang quản lý mẫu tin, địa chỉ nhận webhook, trạng thái tin cập nhật vào kết quả gửi chưa): thêm trang "Mẫu tin ZBS" ở mục 4.5, vòng đời trạng thái tin ở mục 4.10, hai địa chỉ khai với Zalo ở mục 4.16, bảng tổng hợp mọi màn hình và thành phần ở mục 4.17.

Bản thiết kế 7 màn theo phương án (chưa duyệt): https://claude.ai/artifact/4KPt2FpJyipt1Jtq4pLaYC (kết nối OA, trang báo đã kết nối, Mẫu tin ZBS, form chiến dịch, hộp xác nhận chi phí, kết quả gửi, vận hành ZBS cho admin).

## 0. Tóm tắt

**ZBS Template Message là gì.** Đây là tên mới của ZNS: Zalo OA của doanh nghiệp gửi tin theo **mẫu đã được Zalo duyệt** tới **số điện thoại** của khách. Tin đi bằng API chính thức, trả tiền theo từng tin (mẫu thường 200 đ/tin, chưa VAT), tiền trừ vào tài khoản ZBS của khách. Zalo chỉ cho gửi tới người **đã phát sinh giao dịch với doanh nghiệp** (ngoại lệ duy nhất là mã xác thực), nên đây là kênh chăm sóc khách cũ, không phải kênh nhắn người lạ.

**Khác gì các chiến dịch Zalo đang có.** Chiến dịch Zalo hiện nay chạy bằng tài khoản Zalo cá nhân (QR, trình duyệt, Server). ZBS chạy bằng Zalo OA + token của một Zalo App, không có phiên đăng nhập, không có trình duyệt, không có rủi ro khoá nick; đổi lại có tiền, hạn mức ngày của OA, mẫu tin phải duyệt, và giờ cấm gửi 22:00–07:00.

**Em đề xuất:**

1. **Chạy trên máy chủ, không chạy trên Desktop.** Kết nối OA (OAuth), giữ và gia hạn token, nhận webhook của Zalo, và gửi tin đều nằm ở API Web (Fly `aka-agent-web-app`). Token không rời máy chủ. Khách tắt máy chiến dịch vẫn chạy. Web, Desktop, iOS đều tạo chiến dịch qua API.
2. **Bộ gửi riêng cho ZBS**, theo kiểu chiến dịch SMS hiện nay (Desktop không gửi, có nơi khác lấy data đến hạn rồi báo kết quả), không đưa vào engine v2. Lý do ở mục 4.8.
3. **Loại tài khoản mới "Zalo OA"** (`flatform_type = 'zalo_oa'`), hiện trong nhóm Zalo. Loại chiến dịch mới `zbs_send`, tên "Zalo - ZBS - Gửi tin nhắn".
4. **Một Zalo App của akaBiz dùng chung** (mô hình A): khách bấm "Kết nối OA", đăng nhập Zalo, bấm "Cho phép" là xong. Tiền vẫn trừ vào tài khoản ZBS của khách. Mô hình B (khách tự nhập App của họ) để dự phòng. Mô hình A phải xác minh với Zalo trước (mục 1.11, điểm 1 và 2).
5. **Mỗi dòng data mang giá trị cho từng tham số của mẫu** (tên khách, mã đơn, số tiền…): lấy từ cột file, từ cột data sẵn có, hoặc chữ cố định. App kiểm theo luật của mẫu (bắt buộc, độ dài, kiểu) ngay lúc nhập.
6. **Chống gửi trùng là luật cứng**: mỗi dòng data chỉ gọi Zalo một lần; không rõ kết quả thì không gửi lại (gửi trùng là khách mất tiền thật và người nhận bị làm phiền).
7. **Làm theo đợt**: đợt 0 xác minh với OA thật và anh chốt các câu ở mục 11; đợt 1 DB + API + Web (Desktop xem được chiến dịch, mở form Web nhúng); đợt 2 form Desktop riêng, iOS, Nhóm data; sau đó gửi qua UID, gửi theo sự kiện, Public API.

**Các thành phần:** bảng tổng hợp mọi màn hình và thành phần (kết nối OA, mẫu tin, form chiến dịch, địa chỉ nhận webhook, trạng thái tin, kết quả, báo cáo, phần vận hành) kèm đợt làm nằm ở mục 4.17.

**Phải làm trước khi code:** có một OA đã xác thực + tài khoản ZBS có tiền + Zalo App của akaBiz được Zalo duyệt quyền, rồi thử 6 việc ở mục 9 (đợt 0). Kết quả đợt 0 có thể đổi mô hình App (A sang B).

## 1. Tài liệu Zalo nói gì

### 1.1 Khách phải có gì

| Thứ | Ghi chú |
|---|---|
| Zalo OA **đã xác thực** | "Chỉ OA đã xác thực mới liên kết được vào tài khoản ZBS". OA gói miễn phí / chưa xác thực gửi sẽ ra lỗi -135. |
| Tài khoản ZBS | Là "ví": OA liên kết vào đây, tiền gửi tin trừ vào đây. Một tài khoản ZBS liên kết được nhiều OA và nhiều App. |
| Zalo App (AppID) | Là thứ gọi API thay OA. App phải ở trạng thái "Đang hoạt động" và "chỉ gọi được những API đã được xét duyệt". |
| OA uỷ quyền cho App | Admin OA bấm "Cho phép" các nhóm quyền. Từ đó App có token để gọi API thay OA. |
| Mẫu tin đã duyệt | Tạo trong trang tài khoản ZBS, Zalo kiểm duyệt. Chỉ mẫu ở trạng thái ENABLE mới gửi được. |
| Tiền trong tài khoản ZBS | Hết tiền thì lỗi -115. |

Lộ trình 5 bước của Zalo: tạo tài khoản ZBS → tạo / liên kết App → liên kết OA và uỷ quyền App → tạo mẫu, chờ duyệt → nạp tiền, gửi.

### 1.2 Uỷ quyền và token

- Có hai cách lấy token. Cách dùng cho "Ứng dụng của bên thứ 3" là **OAuth v4 có PKCE**:
  1. App tạo `code_verifier` (43 ký tự) và `code_challenge` = Base64(SHA-256(code_verifier)).
  2. Admin OA mở link cấp quyền, chọn OA, bấm "Cho phép". Trình duyệt quay về callback URL của App kèm `code` và `oa_id`. Tài liệu khuyên dùng `state` để biết `code` này thuộc `code_verifier` nào.
  3. App gọi `POST https://oauth.zaloapp.com/v4/oa/access_token` (header `secret_key` = khoá bí mật của App; body `code`, `app_id`, `grant_type=authorization_code`, `code_verifier`) và nhận `access_token`, `refresh_token`, `expires_in`.
- Hạn dùng: mã uỷ quyền 10 phút, dùng một lần. **Access token 25 giờ. Refresh token 3 tháng, dùng một lần**: mỗi lần gia hạn Zalo trả refresh token mới, token cũ hết hiệu lực ngay.
- "Lấy token mới có thể khiến Access token và Refresh token đang dùng của cặp Ứng dụng – OA này hết hiệu lực": một cặp (App, OA) chỉ có một bộ token sống.
- "Mỗi OA có giới hạn số lượng App được ủy quyền nhất định."
- Nhóm quyền liên quan: "Quyền gửi tin qua SĐT" (gửi, trạng thái, hạn mức, chất lượng), "Quyền quản lý Message Template" (danh sách, chi tiết, dữ liệu mẫu, đánh giá), và các nhóm quyền nhận sự kiện (webhook).
- Lỗi -1381: OA chưa cấp cho App quyền "Sử dụng ZBS Account đang kết nối với OA". Đây là quyền để App bên thứ ba gửi tin và tiền trừ vào tài khoản ZBS của OA.

### 1.3 API gửi tin qua SĐT

```
POST https://business.openapi.zalo.me/message/template
header: access_token: <token của OA>
body:   { "phone": "84987654321",
          "template_id": "7895417a7d3f9461cd2e",
          "template_data": { "ky": "1", "thang": "3/2020", "customer_name": "…" },
          "tracking_id": "<mã của mình, tối đa 48 ký tự, không ký tự đặc biệt>" }
trả về: { "error": 0, "message": "Success",
          "data": { "msg_id": "…", "sent_time": "…", "sending_mode": "1",
                    "quota": { "dailyQuota": "500", "remainingQuota": "499" } } }
```

- SĐT viết dạng `84…` (không có dấu +, không có số 0 đầu).
- `tracking_id` bắt buộc. Zalo trả lại nó trong webhook "người dùng nhận tin", nên dùng để đối soát.
- Chế độ thử: thêm `"mode": "development"`, chỉ gửi được tới admin của OA / App (lỗi -126, -127 nếu sai).
- Không dùng trong đợt đầu: gửi bằng SĐT đã băm, mã hoá RSA, tin hành trình (journey), `sending_mode = 3` (gửi vượt hạn mức, chỉ OA được Zalo cho phép).

### 1.4 API mẫu tin

| API | Trả về |
|---|---|
| `GET /template/all?offset&limit≤100&status&filterPreset` | Danh sách mẫu của OA (tên, trạng thái, chất lượng mẫu). Trạng thái: ENABLE, PENDING_REVIEW, REJECT, DISABLE, DELETE. `filterPreset = 0` (mặc định) trả mọi mẫu của OA, `= 1` chỉ trả mẫu do chính App đang gọi tạo ra. |
| `GET /template/info/v2?template_id` | `templateName`, `status`, `reason`, `listParams` (mỗi tham số có `name`, `require`, `type`, `maxLength`, `minLength`, `acceptNull`), `listButtons`, `timeout`, `previewUrl` (link xem trước), `templateTag` (TRANSACTION / CUSTOMER_CARE / PROMOTION), `price_sdt`, `price_uid`. |
| `GET /template/sample-data?template_id` | Bộ dữ liệu mẫu của mẫu tin. |
| Tạo / sửa mẫu, tải ảnh | Có API nhưng Zalo ghi "đang được đánh giá lại" và khuyên tạo mẫu trong trang tài khoản ZBS. |

Kiểu tham số và độ dài tối đa: tên khách hàng 30, số điện thoại 15, địa chỉ 80, mã số 30, nhãn tuỳ chỉnh 30, trạng thái giao dịch 30, thông tin liên hệ 50, danh xưng 5, tên sản phẩm 200, số lượng / số tiền 20 (chỉ số), thời gian 20 (`hh:mm:ss dd/mm/yyyy`, `dd/mm/yyyy`…), URL 200, nội dung chuyển khoản 90. Một mẫu: tiêu đề tối đa 4 tham số, các đoạn chữ tổng tối đa 10 tham số, bảng 2–8 dòng mỗi dòng 1 tham số, 1–3 nút.

### 1.5 API trạng thái, hạn mức, chất lượng

- `GET /message/status?message_id&phone`: trả `status` = 1 (tin đã tới máy, kèm `delivery_time`), 0 (Zalo đã nhận nhưng tin chưa tới máy), -1 (không có tin này). Phải có `message_id` mới hỏi được.
- `GET /message/quota`: `dailyQuota`, `remainingQuota`, và hạn mức tin hậu mãi theo tháng.
- `GET /quality`: chất lượng gửi hiện tại và 7 ngày của OA.
- Em không thấy API đọc **số dư** tài khoản ZBS. App chỉ biết hết tiền khi gửi ra lỗi -115.

### 1.6 Webhook

- Zalo gọi về **webhook URL của App** (https, tên miền, không dùng IP:cổng). App phải trả HTTP 200 trong 2 giây; không thì Zalo gọi lại sau 30 giây, 5 phút, 15 phút, 30 phút, 1 giờ.
- Chữ ký ở header `X-ZEvent-Signature`: `mac = sha256(appId + data + timeStamp + OAsecretKey)`. Phải tính trên nguyên văn thân request.
- Sự kiện dùng được:

| Sự kiện | Dùng để |
|---|---|
| `user_received_message` (có `msg_id`, `tracking_id`, `delivery_time`) | Đánh dấu "Đã nhận". |
| `change_oa_daily_quota` | Cập nhật hạn mức ngày của OA. |
| `change_template_status`, `change_template_quality` | Mẫu bị tắt / đổi chất lượng: dừng chiến dịch dùng mẫu đó. |
| `user_feedback` | Khách chấm điểm (mẫu đánh giá dịch vụ). |
| `user_click_response_button` | Khách bấm nút phản hồi nhanh. |

- Gửi qua SĐT **không có sự kiện "đã xem"**.
- Sự kiện "người dùng nhận tin" mang mã OA (`sender.id`), SĐT người nhận (`recipient.id`), `app_id`, `msg_id`, `tracking_id`, `delivery_time`. Sự kiện về mẫu tin mang `oa_id`, `app_id`, `template_id`, trạng thái cũ / mới và lý do.

### 1.7 Giá và lúc Zalo tính tiền

| Loại mẫu | Đơn giá (đ/tin, chưa VAT) |
|---|---|
| Mẫu tuỳ chỉnh và các loại còn lại | 200 |
| Mã xác thực, yêu cầu chuyển khoản, voucher, vé xe khách | 300 |
| Nút thao tác | Nút đầu của mỗi hạng mục 0 đ, từ nút thứ hai +100 đ mỗi nút |

- **Chỉ tính tiền khi tin tới máy người nhận trong thời hạn của mẫu** (`delivery_time − sent_time` ≤ timeout; mã xác thực 15 giây, các loại khác 7.200 giây). Quá hạn thì không tính. Gọi API lỗi thì không tính.
- Đơn giá thật của từng mẫu đọc ở `price_sdt` của API chi tiết mẫu (ví dụ trong tài liệu ghi 800, bảng giá ghi 200: app lấy theo API, không viết cứng).
- Gửi qua UID (người đã quan tâm OA) rẻ hơn gửi qua SĐT.
- Zalo có chương trình đối tác đại lý (chiết khấu theo sản lượng, phải bán đúng giá niêm yết). Phương án này **không** bán lại tin: khách trả thẳng cho Zalo.

### 1.8 Hạn mức và chất lượng (trang quy định mới 2026)

- Hạn mức ngày của OA theo bậc: 1.000 / 5.000 / **20.000 (bậc khởi đầu của OA mới)** / 50.000 / không giới hạn. Cả ba loại tin đều gửi được ở mọi bậc.
- Lên bậc khi chất lượng 7 ngày "Tốt" và số tin gửi thành công 7 ngày gấp 2 lần hạn mức ngày. Xuống bậc khi chất lượng "Kém". Bị phạt tự động khi số lượt người nhận báo xấu trong ngày vượt 2% hạn mức ngày. Mức an toàn: báo xấu dưới 0,1% mỗi ngày.
- Mẫu bị báo xấu quá ngưỡng sẽ bị tắt (DISABLE).
- Tin hậu mãi (tag PROMOTION): mỗi người nhận tối đa **1 tin hậu mãi mỗi ngày từ một OA** (lỗi -1472 theo ngày, -1471 theo tháng). OA có thêm hạn mức hậu mãi theo tháng (-1441).
- Người nhận chặn OA thì lỗi -141; từ chối loại mẫu này thì -139.
- Trang phụ lục ZNS cũ (bắt đầu 5.000 tin/ngày, hậu mãi mở ở bậc 20.000) đã bị trang mới thay; em dùng trang mới.

### 1.9 Quy định nội dung và giờ gửi

- "Dịch vụ ZBS Template Message hiện chỉ hỗ trợ gửi đến người dùng cuối **đã phát sinh giao dịch với doanh nghiệp**. Ngoại lệ duy nhất là gửi mã xác thực."
- Ba loại (tag): 1 Giao dịch, 2 Chăm sóc khách hàng, 3 Hậu mãi. Mời quan tâm OA, chúc mừng sinh nhật thuộc loại 3.
- **Giờ cấm**: lỗi -133 "Not allow to send message at night from 10pm to 7am Vietnam time" (22:00 đến 07:00 sáng hôm sau). Tài liệu không nói rõ áp cho loại tin nào.

### 1.10 Zalo đã có công cụ "Gửi theo chiến dịch (không cần API)"

Trong trang tài khoản ZBS, khách tải file CSV / XLS (tối đa 100.000 dòng, tên cột = tên tham số) rồi gửi ngay hoặc hẹn giờ (trước ít nhất 30 phút). **Đã chạy thì không dừng được.** Vậy tính năng của mình phải hơn ở những chỗ này:

- Tạm dừng / chạy tiếp, giới hạn số tin mỗi ngày, chọn khung giờ gửi, tự nghỉ giờ cấm và hôm sau gửi tiếp.
- Dùng data sẵn có trong akaAgent (file đã nhập, Nhóm data, kết quả chiến dịch khác), lọc trùng, bỏ người đã từ chối.
- Kết quả từng người, lý do lỗi bằng tiếng Việt, báo cáo chung với các kênh khác, nhiều OA và nhiều nhân viên trong một tổ chức.
- Về sau: gửi tự động theo sự kiện (Quy trình tự động, Public API).

### 1.11 Chỗ tài liệu chưa rõ, phải thử với OA thật

1. **App của bên thứ ba có gửi được mẫu tạo trong tài khoản ZBS của khách không.** Lỗi -117 ghi "OA / App không có quyền dùng mẫu này (mẫu đăng ký với OAID / AppID khác)". Nếu mẫu gắn với AppID thì mô hình A cần thêm bước (khách chọn App của akaBiz khi tạo mẫu) hoặc phải dùng mô hình B. Dấu hiệu thuận lợi: API danh sách mẫu có `filterPreset` phân biệt "mọi mẫu của OA" với "mẫu do App này tạo", tức App đọc được cả mẫu không do nó tạo; còn gửi được hay không thì vẫn phải thử.
2. **Khách có phải liên kết App của akaBiz vào tài khoản ZBS của họ không.** Hướng dẫn nói người liên kết phải là admin của App, mà khách không phải admin App của akaBiz. Em hiểu là đường của bên thứ ba đi bằng quyền "Sử dụng ZBS Account đang kết nối với OA" (lỗi -1381), không cần khách liên kết App. Nhưng lỗi -136 lại ghi "Ứng dụng cần kết nối với ZBS Account", nên có thể App của akaBiz phải liên kết với một tài khoản ZBS của chính akaBiz. Cần thử.
3. Zalo duyệt quyền cho App của akaBiz mất bao lâu, cần hồ sơ gì.
4. Giờ cấm 22:00–07:00 áp cho loại tin nào.
5. Giới hạn tốc độ gọi API (tài liệu không ghi con số nào).
6. Hạn mức ngày đặt lại lúc mấy giờ (em giả định 00:00 giờ Việt Nam).
7. Webhook URL có phải xác minh tên miền không.
8. Zalo có tự bỏ tin trùng `tracking_id` không. Em **giả định là không**, và thiết kế không dựa vào điều đó.
9. Chế độ development có tính tiền không, có tính vào hạn mức không.

## 2. Hiện trạng akaAgent

**Chưa có gì về Zalo OA / ZNS / ZBS** trong `akaAgent` và `akaAgentWebApp`: không có luồng OAuth nào, chưa nơi nào lưu refresh token, chưa có webhook nào phải kiểm chữ ký trên nguyên văn thân request. DB không có bảng nào tên zns / zbs / oa.

**Ba kiểu chạy chiến dịch đang có:**

| Kiểu | Dùng cho | Cách chạy |
|---|---|---|
| Engine v2 | Zalo cá nhân, Facebook, Website | Mỗi data: nhận lượt (`claim_target_v1`) → ghi dấu sắp gửi → báo kết quả (`report_v1`). DB quyết định kết quả theo bảng chính sách. Chạy trên Desktop, App Server (VPS) hoặc worker Fly của ChatApi. |
| Bộ chạy cũ trên Desktop | Email | Desktop gửi SMTP. Tắt máy là dừng. |
| "Nơi khác gửi" | SMS, gọi tự động | Desktop **không** gửi. App điện thoại hỏi DB lấy data đến hạn (`aka_agent_list_sms_due_input_data`: chiến dịch `chờ xử lý`, tới giờ), gửi, rồi báo kết quả (`aka_agent_record_sms_message_status`). Chiến dịch không bao giờ ở `đang chạy`. |

**Ràng buộc ảnh hưởng tới thiết kế** (đều đã đọc trong code / DB):

- Engine v2 chỉ nhận nơi chạy `desktop` / `fly` / `server`; `fly` và `server` chỉ nhận tài khoản Zalo Server. Hàm tính hạn mức coi mọi mã thao tác bắt đầu bằng `zalo_` là thao tác của gói Zalo. Thêm nền tảng mới vào engine phải vá các hàm nóng (nhận lượt, hạn mức, kết thúc lượt…), như V618 đã phải làm cho Website.
- Nhận lượt theo lô của engine (`claim_batch_v1`) gọi lại nhận lượt từng data, nên không rẻ hơn. Bước nhận lượt là phần nặng nhất của engine trên DB (đo 04/12/2026: khoảng 25% thời gian DB giờ cao điểm, trước khi thêm các chỉ mục V717).
- Desktop bản đang phát hành: tài khoản có nền tảng lạ bị bỏ khỏi danh sách (`canUseAccountPlatformWithEntitlements`), còn loại chiến dịch có nền tảng lạ bị coi là Facebook (`getCampaignActionFeature`). Vì vậy dòng `auto_campaign_actions` mới phải `is_active = false`.
- Web: `create_control_campaign` chỉ nhận loại chiến dịch `zalo` / `sms`. Facebook đã phải có RPC tạo / sửa riêng (V696, V707); ZBS cũng vậy.
- Cổng bảo trì đầu ngày: một chiến dịch nằm `đang chạy` với ngày cũ làm **cả nhân viên** đứng (SMS được miễn). Chiến dịch ZBS vì vậy không được nằm ở `đang chạy`.
- Dòng data (`auto_campaign_input_data`) có `name`, `phone`, `uid`, `email`, `info1`…`info5`, `content`, `note`, `schedule`. Không có cột JSON tự do, nhưng có `content` kiểu chữ (SMS đang dùng để chứa nội dung đã điền sẵn).
- Một lần nhập file tối đa 10.000 dòng. RPC hàng loạt tối đa 10.000 dòng / 60 giây.
- API Web đã có khuôn cho vòng chạy nền: lớp có start / stop, hẹn giờ nối tiếp có lệch ngẫu nhiên, giữ quyền chạy bằng dòng thuê trong DB, bật tắt bằng biến môi trường (`proxyCheck.scheduler.ts`, bộ máy Quy trình tự động `journeys.engine.ts`). Máy Fly hiện là 1 tiến trình, 2 GB, CPU dùng chung.
- Đã có sẵn cơ chế trạng thái phụ sau khi gửi: `auto_status_event_rules` + `aka_agent_engine_apply_status_event_v1` (SMS dùng cho "Đã nhận").

## 3. Phạm vi

**Đợt đầu (đợt 1):**

- Kết nối Zalo OA (OAuth), giữ token, hiện trạng thái kết nối, hạn mức ngày, chất lượng.
- Trang "Mẫu tin ZBS": đồng bộ danh sách mẫu tin của OA, xem trạng thái, xem trước, tham số và đơn giá (chỉ xem; tạo và sửa mẫu vẫn làm trên trang của Zalo).
- Chiến dịch "Zalo - ZBS - Gửi tin nhắn": chọn OA, chọn mẫu, gán tham số, nhập người nhận (file hoặc dán), lịch chạy, giới hạn, gửi thử, tạm dừng / chạy tiếp / xoá, thêm data.
- Địa chỉ webhook nhận sự kiện của Zalo; trạng thái từng tin (Zalo đã nhận, đã tới máy, chưa tới máy, lỗi kèm lý do) cập nhật vào kết quả gửi; báo cáo; thông báo khi chiến dịch dừng / xong.
- Mặt làm việc: Web đầy đủ. Desktop bản mới thấy tài khoản Zalo OA và chiến dịch ZBS, xem kết quả, tạm dừng / chạy tiếp, mở form tạo chiến dịch là trang Web nhúng (như trang Tự động hóa).

**Để sau:**

- Form Desktop riêng, iOS.
- Người nhận lấy từ Nhóm data, đồng bộ Google Sheet, lặp lại theo tuần / tháng, chống gửi lặp N ngày.
- Gửi qua UID cho người đã quan tâm OA (rẻ hơn), mẫu hành trình.
- Gửi theo sự kiện: bước "Gửi ZBS" trong Quy trình tự động, Bot sự kiện, Public API (gửi một tin khi có đơn hàng).
- Mô hình B (khách dùng App riêng), nếu đợt 0 không buộc phải làm sớm.
- Tạo mẫu tin ngay trong akaAgent (API của Zalo còn "đang được đánh giá lại").

**Không làm:**

- Bán lại tin, nạp tiền hộ, giữ tiền của khách.
- Gửi vượt hạn mức (`sending_mode = 3`), SĐT băm, mã hoá RSA.
- Bất kỳ cách nào gửi tới người chưa từng giao dịch với khách: trái quy định của Zalo và làm OA của khách bị phạt.

## 4. Thiết kế

### 4.1 Tổng quan

```
Web / Desktop / iOS
   │  tạo, sửa chiến dịch; kết nối OA; xem kết quả        (API Web, phiên của khách)
   ▼
API Web (Fly aka-agent-web-app)
   ├─ OAuth: /zalo-oa/v1/oauth/start, /oauth/callback      ──►  Zalo OAuth
   ├─ Vòng gia hạn token (mỗi OA một lần mỗi ngày)         ──►  Zalo OAuth
   ├─ Đồng bộ mẫu tin, hạn mức, chất lượng                 ──►  Zalo OpenAPI
   ├─ BỘ GỬI ZBS: nhận lô → gửi → báo lô                   ──►  POST /message/template
   └─ Webhook: /zalo-oa/v1/webhook  ◄── Zalo (đã nhận, hạn mức, trạng thái mẫu, đánh giá)
   │
   ▼
Supabase (akachat): tài khoản Zalo OA, token (đã mã hoá), mẫu tin, chiến dịch,
   data người nhận, sổ lượt gửi, kết quả (auto_campaign_details), bảng xử lý mã lỗi
```

Desktop và iOS không gọi Zalo, không giữ token. Chúng chỉ đọc / ghi qua API Web.

### 4.2 Zalo App: hai mô hình

| | A. Một App của akaBiz (đề xuất) | B. Khách dùng App của họ |
|---|---|---|
| Khách phải làm | Bấm "Kết nối OA" → đăng nhập Zalo → chọn OA → "Cho phép" | Tự tạo App trên Zalo for Developers, xin duyệt quyền, khai callback + webhook về địa chỉ của akaAgent, dán AppID + khoá bí mật vào akaAgent |
| Tiền | Trừ vào tài khoản ZBS của khách (quyền "Sử dụng ZBS Account đang kết nối với OA") | Trừ vào tài khoản ZBS của khách |
| Webhook | Về một địa chỉ của akaBiz, có ngay | Chỉ có nếu khách khai đúng địa chỉ; không thì phải hỏi `/message/status` từng tin |
| Ảnh hưởng App khác của khách | Không: token theo cặp (App, OA), App của akaBiz là cặp riêng | Nếu khách đã dùng App này ở hệ thống khác thì hai bên đá token của nhau |
| akaBiz phải làm | Có App được Zalo duyệt các nhóm quyền ở mục 1.2; giữ khoá bí mật của App | Giữ khoá bí mật App của từng khách (thêm rủi ro) |
| Rủi ro | Phụ thuộc kết quả xác minh điểm 1 và 2 của mục 1.11; App bị Zalo khoá thì mọi khách dừng | Khó dùng, nhiều khách không làm nổi |

Đề xuất: làm A. Bảng DB thiết kế sẵn cột "App thuộc ai" (hệ thống / tổ chức) để thêm B mà không đổi cấu trúc.

Luật kèm theo: **một OA chỉ gắn với một tài khoản akaAgent cho mỗi App.** Cấp quyền lần hai cho cùng cặp (App, OA) làm bộ token đầu hết hiệu lực, nên nếu OA đã được kết nối ở tổ chức khác thì kết nối mới bị từ chối kèm câu giải thích; kết nối lại trong cùng tài khoản thì thay token cũ.

### 4.3 Tài khoản "Zalo OA" và kết nối

- `auto_accounts.flatform_type = 'zalo_oa'`. Không dùng `zalo` + cờ, vì hàng chục chỗ đang coi `zalo` là nick cá nhân có phiên đăng nhập (QR, AutoCheck, nơi chạy Server / Fly, quét data, chép phiên).
- `login_status`: `đã đăng nhập` khi token còn dùng được, `chưa đăng nhập` khi gia hạn token hỏng hoặc OA thu hồi quyền.
- Thông tin riêng của OA nằm ở bảng `auto_zalo_oa_connections` (mã OA, tên, ảnh, hạn token, hạn mức ngày, hạn mức còn lại, chất lượng, lần đồng bộ cuối).

Luồng "Kết nối OA":

1. Khách bấm "Thêm tài khoản" → "Zalo OA" → "Kết nối OA".
2. API Web tạo `code_verifier`, lưu phía máy chủ kèm một `state` có chữ ký (gắn nhân viên, tổ chức, hạn 10 phút), rồi chuyển trình duyệt sang link cấp quyền của Zalo.
3. Admin OA chọn OA, bấm "Cho phép". Zalo chuyển về `/zalo-oa/v1/oauth/callback?code=…&oa_id=…&state=…`.
4. API Web kiểm `state`, đổi `code` lấy token, mã hoá token rồi lưu, tạo / cập nhật tài khoản Zalo OA, đọc tên OA, hạn mức, danh sách mẫu.
5. Trang kết quả: "Đã kết nối OA <tên>." Web quay lại trang Tài khoản. Desktop mở bước 2 bằng trình duyệt của máy (kèm vé một lần do API cấp cho phiên Desktop), xong thì Desktop tự tải lại danh sách tài khoản.

Trang tài khoản Zalo OA hiện: tên OA, trạng thái kết nối, hạn mức hôm nay (đã dùng / còn lại), chất lượng, số mẫu dùng được, nút "Đồng bộ mẫu tin", "Kết nối lại", "Ngắt kết nối".

Trước khi bấm kết nối, app hiện danh sách việc khách phải có sẵn (mục 1.1) kèm link hướng dẫn của Zalo, vì phần lớn lỗi lúc đầu sẽ là OA chưa xác thực, chưa có tài khoản ZBS, chưa có mẫu.

### 4.4 Token

- Lưu ở `private.auto_zalo_oa_tokens`, **đã mã hoá ở tầng ứng dụng** (AES-256-GCM, khoá nằm trong secret của Fly). Chỉ `service_role` đọc được. Renderer, preload, Desktop, iOS, log không bao giờ thấy token.
- Khoá bí mật của App và khoá ký webhook nằm trong secret của Fly, đặt bằng `fly secrets import --stage`.
- **Gia hạn tập trung, có khoá theo dòng**: refresh token dùng một lần, nên hai tiến trình cùng gia hạn là mất token. Chỉ một nơi được gia hạn một OA tại một thời điểm (giữ dòng thuê trong DB), nơi khác chờ rồi đọc token mới.
- Vòng gia hạn: mỗi 10 phút tìm OA có access token còn dưới 3 giờ thì gia hạn. Như vậy mỗi OA gia hạn một lần mỗi ngày, kể cả khi không gửi gì, nên refresh token không bao giờ để tới hạn 3 tháng.
- Gia hạn hỏng do mạng: thử lại lượt sau. Zalo từ chối (token bị thu hồi, hết hạn): đặt OA về `chưa đăng nhập`, giữ chiến dịch ở trạng thái chờ kèm ghi chú, báo khách "kết nối lại".
- Gửi ra lỗi -124 (token không hợp lệ): gia hạn một lần rồi để dòng data về hàng đợi; vẫn lỗi thì coi như mất kết nối.

### 4.5 Mẫu tin

- Bảng `auto_zbs_templates` (theo tài khoản OA + mã mẫu): tên, trạng thái, lý do, loại (tag), danh sách tham số, nút, thời hạn, link xem trước, đơn giá, chất lượng, lần đồng bộ cuối.
- Đồng bộ: lúc kết nối, khi khách bấm "Đồng bộ mẫu tin", khi mở form chiến dịch mà bản lưu cũ hơn 10 phút, khi có webhook đổi trạng thái / chất lượng mẫu, và mỗi ngày một lần cho mẫu đang được chiến dịch chờ gửi dùng.
- Form chỉ cho chọn mẫu ENABLE. Mẫu đang chờ duyệt / bị từ chối / bị tắt hiện mờ kèm lý do.
- Mẫu đổi sang DISABLE / REJECT khi chiến dịch đang chờ gửi: chiến dịch tạm dừng kèm ghi chú.
- Tạo mẫu: dẫn khách sang trang tài khoản ZBS (nút "Tạo mẫu trên Zalo"), xong quay lại bấm đồng bộ.

**Trang "Mẫu tin ZBS"** (đợt 1, chỉ xem; tên nhãn là bản nháp):

- Vào từ trang tài khoản Zalo OA (tab "Mẫu tin") và từ form chiến dịch ("Xem tất cả mẫu"). Không gộp vào trang "Mẫu nội dung" đang có: mẫu nội dung là chữ khách tự soạn trong akaAgent, còn mẫu tin ZBS do Zalo giữ và duyệt.
- Danh sách theo OA, lọc theo trạng thái và loại tin, tìm theo tên / mã mẫu. Mỗi dòng: tên, mã mẫu, loại tin (Giao dịch / Chăm sóc khách hàng / Hậu mãi), trạng thái (Dùng được / Chờ duyệt / Bị từ chối / Bị tắt) kèm lý do Zalo ghi, chất lượng mẫu, đơn giá, số tham số, số chiến dịch đang chờ gửi dùng mẫu này, lần đồng bộ cuối.
- Chi tiết một mẫu: khung xem trước (link xem trước của Zalo), danh sách tham số (tên, kiểu, bắt buộc, độ dài), các nút, thời hạn tính tiền, dữ liệu mẫu.
- Hành động: "Đồng bộ mẫu tin", "Tạo mẫu trên Zalo" (mở trang tài khoản ZBS), "Tải file mẫu" (file Excel có sẵn cột SĐT và một cột cho mỗi tham số), "Tạo chiến dịch với mẫu này".
- Mẫu bị tắt / bị từ chối mà có chiến dịch đang chờ gửi thì hiện cảnh báo ở cả trang này lẫn chiến dịch.
- Không tạo, sửa, xoá mẫu trong akaAgent ở đợt này: tài liệu Zalo ghi API tạo / sửa mẫu "đang được đánh giá lại", và mẫu nào cũng phải qua Zalo duyệt, nên làm ở trang của Zalo là chắc nhất.

### 4.6 Form chiến dịch

Bốn khối, theo kiểu form Facebook trên Web:

1. **Tài khoản và mẫu tin.** Chọn Zalo OA (một OA mỗi chiến dịch). Chọn mẫu: hiện tên, loại tin, đơn giá, khung xem trước. Nếu mẫu là loại Hậu mãi, hiện nhắc "mỗi người nhận tối đa 1 tin hậu mãi mỗi ngày từ OA này".
2. **Nội dung tham số.** Mỗi tham số của mẫu một dòng: tên tham số, kiểu, giới hạn độ dài, và nguồn giá trị:
   - **Cột của file** (mặc định khi file có cột trùng tên tham số),
   - **Cột data sẵn có**: tên, SĐT, Info1–Info5, hoặc biến quen thuộc (`#{INPUT_FULLNAME}`, `#{FIRST_NAME}`, `#{TODAY(dd/MM/yyyy)}`…) qua bộ điền biến dùng chung,
   - **Chữ cố định** cho mọi người nhận.
   Bên phải là bản xem trước điền bằng dòng data đầu tiên.
3. **Người nhận.** Nhập file Excel / CSV hoặc dán. Cột bắt buộc: SĐT. Tên cột trùng tên tham số thì tự nhận (giống cách công cụ của Zalo làm, khách dùng lại được file cũ). Có nút tải file mẫu sinh theo mẫu tin đang chọn. App kiểm từng dòng: SĐT hợp lệ, đủ tham số bắt buộc, không quá độ dài, đúng kiểu số / ngày; dòng sai hiện lý do và cách sửa (dùng khung "Vì sao bị loại" đã có). Lọc trùng SĐT trong file; hỏi lọc trùng với người đã nhận ở chiến dịch ZBS cùng mẫu trong N ngày.
4. **Lịch chạy và giới hạn.**
   - Ngày giờ bắt đầu, giờ dừng mỗi ngày (mặc định gửi 08:00–21:00), hôm sau gửi tiếp từ giờ bắt đầu. Không cho chọn giờ trong khoảng cấm 22:00–07:00.
   - Số tin tối đa mỗi ngày (để trống = theo hạn mức của OA).
   - "Chừa lại hạn mức": số tin trong hạn mức ngày của OA để dành cho hệ thống khác của khách (ví dụ tin xác nhận đơn, OTP). Mặc định 0.
   - Tốc độ: Chậm / Vừa / Nhanh (mục 4.9).

Trước khi lưu, một hộp xác nhận:

- "Dự kiến gửi N tin × G đ = T đ (chưa VAT), trừ vào tài khoản ZBS của OA <tên>. Zalo chỉ tính tiền những tin tới máy người nhận."
- Ô phải tích: "Danh sách này là khách đã giao dịch với doanh nghiệp tôi." (câu chờ anh duyệt; lý do ở mục 1.9).

**Gửi thử**: nút "Gửi thử tới số của tôi" gọi API ở chế độ development (chỉ tới admin OA / App). Có làm trong đợt 1 hay không tuỳ kết quả xác minh điểm 9 mục 1.11.

Chiến dịch lưu ở `auto_campaigns` như các loại khác; phần riêng nằm trong `extra_settings.zbs`: mã mẫu, bản chụp danh sách tham số lúc lưu, cách gán tham số, số chừa lại, tốc độ.

### 4.7 Data người nhận

- Mỗi người nhận một dòng `auto_campaign_input_data`: `phone` (đã chuẩn hoá), `name`, `info1`…`info5` như cũ.
- Giá trị tham số riêng của dòng (các cột file trùng tên tham số) gói thành JSON trong cột **`content`** sẵn có, ví dụ `{"p":{"order_code":"DH1208","cost":"350000"}}`. Không thêm cột vào bảng nóng này.
- Lúc gửi, bộ gửi dựng `template_data` cho từng dòng từ cách gán của chiến dịch + dòng data, kiểm lại theo danh sách tham số của mẫu. Dòng không hợp lệ được đóng với lý do rõ ràng, không gọi Zalo.
- Thêm data sau khi tạo: được, kể cả khi chiến dịch đang gửi (chiến dịch ZBS luôn ở `chờ xử lý`). Chiến dịch đã hoàn thành mà thêm data thì mở lại.
- Đợt 2: nguồn là Nhóm data (cần sửa các hàm gắn nguồn đang viết cứng danh sách loại chiến dịch) và Google Sheet.

### 4.8 Bộ chạy: hai cách, em đề xuất cách 1

| | 1. Bộ gửi riêng trong API Web (đề xuất) | 2. Đưa vào engine v2 |
|---|---|---|
| Nơi chạy | API Web | Worker Fly của ChatApi (nơi chạy `fly`) |
| Đụng hàm đang chạy production | Không. Chỉ thêm bảng và hàm mới | Phải vá hàm nhận lượt, hạn mức, kết thúc lượt, các ràng buộc nơi chạy / nền tảng: đều là hàm nóng, mỗi bản vá phải dựng trên thân production mới nhất |
| Chi phí DB mỗi tin | Nhận và báo theo lô ~200 dòng mỗi lời gọi | 3 lời gọi nặng mỗi tin (nhận lượt, ghi dấu, báo) |
| Chính sách lỗi | Bảng riêng, gọn (mã Zalo → cách xử lý) | Dùng bảng chính sách chung, được sẵn chuỗi lỗi, khoá thao tác, tra lỗi |
| Lõi engine | Không đụng | Thêm cổng ZBS vào lõi, chép sang ChatApi, deploy `worker` |
| Phải viết lại | Xét đến hạn, giới hạn ngày, áp cách xử lý lỗi (đơn giản hơn nhiều vì không có phiên, không có trình duyệt, không có nghỉ ngẫu nhiên) | Ít hơn |
| Sự cố lây | Lỗi của ZBS không chạm chiến dịch Zalo / Facebook | Lỗi ở hàm chung ảnh hưởng mọi chiến dịch |

ZBS là gửi API hàng loạt, một OA có thể gửi 20.000 tin mỗi ngày, không cần giả lập người dùng. Engine v2 được thiết kế cho từng lượt gửi chậm, đắt, dễ hỏng giữa chừng. Dùng nó cho ZBS là trả giá cao nhất ở đúng chỗ DB đang nặng nhất, và phải sửa những hàm rủi ro nhất. Cách 1 theo đúng tiền lệ SMS.

**Trạng thái chiến dịch (theo tiền lệ SMS):**

- `chờ xử lý` suốt lúc còn data chờ gửi (kể cả đang gửi). **Không bao giờ `đang chạy`**, để cổng bảo trì đầu ngày và các hàm dọn lượt của Desktop / App Server không đụng tới.
- `tạm dừng` khi khách bấm dừng hoặc gặp lỗi phải dừng (kèm ghi chú).
- `hoàn thành` khi không còn dòng chờ gửi và không còn tin đang gửi dở.
- Dòng data cũng **không** chuyển `đang chạy`: dấu giữ chỗ nằm ở sổ lượt gửi. Nhờ vậy không hàm khôi phục nào hiện có đọc nhầm dòng đang gửi là "dừng đột ngột".

**Vòng chạy** (một vòng mỗi ~2 giây, chỉ một tiến trình giữ quyền chạy):

1. **Nhận lô** (một lời gọi DB, tính theo tập hợp): chọn chiến dịch ZBS đến hạn (tới ngày giờ bắt đầu, đang trong khung giờ gửi, ngoài giờ cấm, OA còn kết nối, OA và chiến dịch không trong thời gian chờ, chưa chạm giới hạn ngày, tổ chức còn quyền dùng). Chia phần công bằng giữa các OA. Lấy các dòng `chờ xử lý` chưa có lượt gửi nào, khoá bằng `FOR UPDATE SKIP LOCKED`, ghi vào **sổ lượt gửi** mỗi dòng một bản ghi trạng thái "đang gửi" kèm `tracking_id` (ví dụ `aka19078149x1`). Dòng bị loại không cần gọi Zalo (SĐT sai, người nhận trong danh sách từ chối, trùng SĐT đã gửi trong chiến dịch) được đóng luôn ở bước này.
2. **Gửi**: dựng `template_data`, gọi Zalo với số lời gọi đồng thời có giới hạn (theo OA và toàn hệ thống), hạn chờ 15 giây mỗi lời gọi. Không tự gọi lại, trừ khi chắc chắn yêu cầu chưa rời máy (lỗi mở kết nối).
3. **Báo lô** (một lời gọi DB): cập nhật sổ lượt gửi; ghi kết quả vào `auto_campaign_details` (thao tác `zbs_send`); đóng dòng data hoặc trả về hàng đợi tuỳ mã lỗi; cập nhật hạn mức OA theo số Zalo trả về; áp cách xử lý lỗi (chờ, tạm dừng, mất kết nối); cộng số đã gửi trong ngày; chiến dịch hết data thì `hoàn thành`.

**Khi không rõ kết quả** (hết giờ chờ, Zalo trả 5xx, lỗi -100, tiến trình chết giữa lúc gửi): bản ghi ở sổ lượt gửi vẫn là "đang gửi" hoặc "không rõ". **Không gửi lại.** Đối soát bằng webhook "người dùng nhận tin" (có `tracking_id`): tin tới thì thành "thành công, đã nhận". Sau thời hạn của mẫu (2 giờ) cộng một khoảng dự phòng mà vẫn không có gì: ghi "Chưa xác nhận được tin đã gửi, không gửi lại để tránh trùng". Trường hợp này khách không mất tiền, vì Zalo không tính tiền tin không tới trong thời hạn.

**Khi API Web khởi động lại** (deploy): nhận tín hiệu dừng thì thôi nhận lô mới, chờ các lời gọi đang bay xong rồi báo lô. Cần tăng thời gian chờ tắt của máy Fly. Lô nào không kịp báo thì đi đường "không rõ kết quả" ở trên.

**Nơi đặt bộ gửi**: đợt 1 chạy trong tiến trình API Web hiện có, có công tắc tắt nhanh. Khi lượng gửi lớn thì tách thành nhóm tiến trình riêng trên Fly (cùng mã nguồn, chỉ bật vòng ZBS) để deploy API không làm gián đoạn gửi.

### 4.9 Lịch, tốc độ, hạn mức, tiền

- **Lịch**: dùng đúng các cột sẵn có với nghĩa sẵn có. `schedule` = ngày giờ bắt đầu; `daily_stop_time` = giờ dừng mỗi ngày; `continue_next_day = true` = hôm sau gửi tiếp từ giờ bắt đầu. Bộ gửi tự xét "đang trong khung giờ" theo giờ trong ngày, không phụ thuộc bước dời lịch đầu ngày của Desktop. Nếu Desktop bản cũ có dời `schedule` sang hôm nay (cùng giờ) thì kết quả vẫn đúng.
- **Giờ cấm**: thiết lập `zbs.quiet_hours` (mặc định 22:00–07:00) chặn cứng ở bước nhận lô. Nếu Zalo vẫn trả -133 thì chiến dịch chờ tới 07:00, dòng data về hàng đợi.
- **Tốc độ**: Chậm 1 tin/giây, Vừa 5 tin/giây (mặc định), Nhanh 20 tin/giây cho mỗi OA; có trần toàn hệ thống trong thiết lập. Các con số này là giả định tới khi đo được giới hạn thật của Zalo ở đợt 0. Ở mức Vừa, 20.000 tin mất khoảng 67 phút.
- **Hạn mức ngày của OA**: đọc từ câu trả lời của mỗi lần gửi và từ webhook đổi hạn mức. Còn lại ≤ số "chừa lại" thì các chiến dịch của OA chờ tới hôm sau. Lỗi -144 cũng vậy.
- **Giới hạn ngày của chiến dịch**: đếm số tin Zalo đã nhận trong ngày của chiến dịch.
- **Hết tiền (-115, -137)**: tạm dừng mọi chiến dịch đang gửi của OA đó, ghi chú "Tài khoản ZBS của OA đã hết tiền. Nạp tiền rồi bấm Tiếp tục." Dòng data vừa lỗi về hàng đợi (Zalo không gửi, không tính tiền).
- **Dừng theo chuỗi lỗi**: nhiều tin liền nhau cùng lỗi không thuộc loại "do người nhận" (mặc định 20 tin) thì tạm dừng chiến dịch, để một lỗi cấu hình không đốt cả danh sách.

### 4.10 Kết quả và trạng thái

| Chuyện xảy ra | Dòng kết quả (`auto_campaign_details`) | Dòng data |
|---|---|---|
| Zalo nhận tin (`error = 0`) | "thành công", lưu `msg_id`, `tracking_id`, mã mẫu | `hoàn thành` |
| Webhook báo tin tới máy | Thêm trạng thái phụ "Đã nhận" + giờ nhận | |
| Lỗi do người nhận (không có Zalo, chặn OA, từ chối loại tin, quá giới hạn hậu mãi…) | "thất bại" hoặc "không tồn tại", kèm lý do tiếng Việt và mã | `hoàn thành` + ghi chú |
| Lỗi dữ liệu của dòng (thiếu tham số, quá dài, sai kiểu) | "thất bại" kèm tên tham số sai | `hoàn thành` + ghi chú |
| Lỗi phải chờ (hết hạn mức, giờ cấm, token) | Không ghi dòng kết quả | Về `chờ xử lý` |
| Lỗi phải dừng (hết tiền, mẫu bị tắt, OA bị khoá, mất quyền) | Không ghi dòng kết quả | Về `chờ xử lý`; chiến dịch `tạm dừng` |
| Không rõ kết quả | "lỗi": "Chưa xác nhận được tin đã gửi, không gửi lại để tránh trùng"; đổi thành "thành công" nếu sau đó có webhook | `hoàn thành` + ghi chú |

- Kết quả ghi đúng hợp đồng kết quả hành động hiện có (mã trạng thái, có tính lượt hay không), để tab Kết quả chạy, tab Báo cáo, Tự động hóa "theo kết quả chiến dịch", "Sau khi chạy: đưa khách vào nhóm" dùng được mà không viết lại.
- "Đã nhận" đi qua cơ chế trạng thái phụ sẵn có (thêm sự kiện `zbs.delivered`), áp theo lô. Có công tắc tắt nếu lượng ghi vào `auto_campaign_details` làm DB nặng.
- Đánh giá của khách (mẫu đánh giá dịch vụ) và lượt bấm nút phản hồi: lưu bảng phụ, hiện ở kết quả; đợt 1 chỉ lưu, chưa làm màn hình riêng.
- Ước tính chi phí đã gửi của chiến dịch = số tin có "Đã nhận" trong thời hạn × đơn giá mẫu. Ghi rõ là ước tính; số chính thức ở trang tài khoản ZBS.

**Vòng đời trạng thái của một tin** (lưu ở sổ lượt gửi, hiện ở kết quả từng người):

```
chờ gửi → đang gửi ─┬─► Zalo đã nhận ("thành công") ─┬─► Đã nhận (tin tới máy, có giờ nhận)
                    │                                └─► Chưa tới máy (hết thời hạn của mẫu, Zalo không tính tiền)
                    ├─► thất bại / không tồn tại (kèm lý do và mã)
                    └─► không rõ ─┬─► Đã nhận (có webhook)
                                  └─► "Chưa xác nhận được tin đã gửi, không gửi lại để tránh trùng"
```

Hai nguồn cập nhật "Đã nhận":

1. **Webhook "người dùng nhận tin"** (nguồn chính): tìm lượt gửi theo `tracking_id` (dự phòng `msg_id`), ghi giờ nhận theo `delivery_time`, thêm trạng thái phụ "Đã nhận" vào dòng kết quả. Sự kiện tới trước khi bộ gửi báo lô xong thì nằm chờ trong hộp thư thô rồi được áp lại.
2. **Hỏi lại Zalo** (dự phòng khi webhook lạc, ví dụ API Web ngừng lâu hơn 1 giờ nên Zalo thôi gọi lại): tin Zalo đã nhận mà quá 15 phút chưa có sự kiện thì bộ gửi hỏi `GET /message/status` theo lô nhỏ, tối đa 3 lần mỗi tin (sau 15 phút, sau 1 giờ, sau thời hạn của mẫu), có trần số lời gọi mỗi phút cho mỗi OA. Các con số là thiết lập, có công tắc tắt; trần lời gọi chốt sau khi đo ở đợt 0 (điểm 5 mục 1.11).

Hết thời hạn của mẫu mà tin vẫn chưa tới máy: thêm trạng thái phụ "Chưa tới máy". Dòng kết quả vẫn là "thành công" (Zalo đã nhận tin), để cách tính lượt và báo cáo giống các chiến dịch khác; số tin tính tiền ước tính chỉ đếm tin "Đã nhận". Anh chốt cách ghi này ở câu 8 mục 11.

Kết quả từng người hiện: trạng thái, trạng thái phụ (Đã nhận lúc … / Chưa tới máy), lý do khi lỗi, giờ gửi, mã tin của Zalo. Đầu trang kết quả của chiến dịch có các số: tổng, chờ gửi, Zalo đã nhận, đã tới máy, chưa tới máy, thất bại (chia theo lý do), chi phí ước tính. Zalo không có sự kiện "đã xem" cho tin gửi qua SĐT nên không có cột này.

### 4.11 Xử lý mã lỗi

Bảng `private.auto_zbs_error_rules` (sửa bằng dữ liệu, không cần phát hành): mỗi mã lỗi Zalo ứng với mã công khai của akaAgent, câu cho khách, cách xử lý dòng data, cách xử lý chiến dịch, cách xử lý tài khoản, và loại chờ. Bảng đề xuất đầy đủ ở Phụ lục A. Mã lạ chưa có trong bảng: coi là không rõ kết quả nếu yêu cầu đã gửi đi, ghi lại nguyên văn để bổ sung.

### 4.12 Chống gửi trùng và danh sách từ chối

- **Sổ lượt gửi** (`auto_zbs_messages`) là nguồn sự thật: mỗi dòng data tối đa một lượt gửi được Zalo nhận. `tracking_id` duy nhất. Ghi vào sổ **trước** khi gọi Zalo.
- Dòng data chỉ được gửi lượt mới khi lượt trước **chắc chắn** chưa tới Zalo hoặc Zalo đã từ chối bằng một mã thuộc loại "chờ".
- Trùng SĐT trong cùng chiến dịch: chặn ở form và chặn lại ở bước nhận lô.
- **Danh sách từ chối theo OA** (`auto_zbs_suppressions`): người chặn OA (-141), người từ chối loại mẫu (-139), số không có Zalo (-118, có hạn, ví dụ 30 ngày vì số có thể đăng ký Zalo sau). Lần sau bỏ qua ở bước nhận lô, không gọi Zalo, ghi kết quả "bỏ qua" kèm lý do. Khách xem và gỡ được từng số.
- Chống gửi lặp N ngày giữa các chiến dịch: đợt 2.

### 4.13 Tiến trình, ghi chú, thông báo, báo cáo

- **Tiến trình**: không in một dòng cho mỗi tin (20.000 dòng là vô dụng). In khi bắt đầu, mỗi lô gộp tối đa một dòng mỗi 10 giây ("💬 Đã gửi 200 tin: 197 thành công, 3 thất bại"), khi chờ / tạm dừng (kèm lý do), khi hoàn thành.
- **Ghi chú chiến dịch** khi chờ: "⏳ Hết hạn mức gửi hôm nay của OA, gửi tiếp lúc 07:00 ngày mai", "⏳ Ngoài giờ gửi, gửi tiếp lúc 08:00"… Nút "Lý do đang chờ" đọc từ bảng trạng thái của bộ gửi.
- **Thông báo**: chiến dịch hoàn thành / bị tạm dừng đi qua trung tâm thông báo sẵn có (trigger theo trạng thái chiến dịch là chung). Thêm một loại: OA mất kết nối.
- **Báo cáo**: thêm thao tác `zbs_send` vào các danh sách thao tác đang viết cứng (báo cáo hiệu quả, giới hạn lượt, tab Hành động, tên thao tác).
- **Hỏi đáp chiến dịch / Chẩn đoán**: hàm lấy bằng chứng hiện từ chối nền tảng lạ. Đợt 1 ẩn nút này với chiến dịch ZBS.

### 4.14 Quyền dùng và gói

- Công tắc `zbs.campaigns`: tắt / danh sách tổ chức / mọi tổ chức. Lúc đầu chỉ tổ chức 1.
- Hai hàm kiểm quyền tài khoản (`private.app_access_validate_account`, `aka_agent_app_access_account_allowed`) phải nhận `zalo_oa`, như V596 đã làm cho fanpage.
- Bán thế nào là việc anh chốt (mục 11, câu 5). Phương án kỹ thuật đơn giản nhất cho đợt thử: tổ chức có gói Zalo còn hạn thì dùng được, tài khoản Zalo OA không chiếm suất tài khoản Zalo, tối đa 5 OA mỗi tổ chức (thiết lập). Cách này cũng tránh phải sửa bước đăng nhập Web (tổ chức phải có năng lực Zalo hoặc SMS mới vào được Web).

### 4.15 Bảo mật

- Token, khoá bí mật App, khoá webhook: chỉ ở máy chủ (mục 4.4). Không vào log; log chỉ ghi mã OA và 4 ký tự cuối của `tracking_id` khi cần.
- OAuth: `state` có chữ ký và hạn 10 phút, dùng một lần; `code_verifier` lưu phía máy chủ; callback chỉ nhận `state` do chính mình cấp.
- Webhook: kiểm chữ ký trên nguyên văn thân request, so sánh an toàn thời gian; kiểm `app_id`; bỏ sự kiện quá cũ; chống lặp theo (loại sự kiện, `msg_id`); trả 200 ngay rồi xử lý sau qua bảng hộp thư thô; giới hạn kích thước thân request.
- Mọi lời gọi của khách kiểm nhân viên / tổ chức sở hữu tài khoản OA và chiến dịch. Bảng mới bật RLS, thu quyền của `anon` / `authenticated` (quyền mặc định của schema `public` tự cấp cho các vai trò này, phải thu từng vai trò).
- SĐT người nhận là dữ liệu của khách: không ghi vào log máy chủ; sổ lượt gửi không lưu nội dung tham số; dọn sổ lượt gửi sau 90 ngày, hộp thư webhook sau 7 ngày.

### 4.16 Hai địa chỉ khai với Zalo: callback và webhook

Cả hai nằm ở API Web, trên tên miền đang chạy `agent.akabiz.net` (đường dẫn dưới đây là đề xuất, chốt lúc code):

| Địa chỉ | Dùng để | Ai gọi |
|---|---|---|
| `https://agent.akabiz.net/api/aka-agent/zalo-oa/v1/oauth/callback` | Nhận mã cấp quyền sau khi admin OA bấm "Cho phép" (mục 4.3) | Trình duyệt của khách, do Zalo chuyển về |
| `https://agent.akabiz.net/api/aka-agent/zalo-oa/v1/webhook` | Nhận sự kiện: tin tới máy, đổi hạn mức, đổi trạng thái / chất lượng mẫu, đánh giá, bấm nút (mục 1.6) | Máy chủ Zalo |

- **Mô hình A**: akaBiz khai hai địa chỉ này **một lần** trong trang cấu hình Zalo App của mình. Khách không phải khai gì và không cần biết địa chỉ này. Một địa chỉ webhook nhận sự kiện của mọi OA đã cấp quyền cho App: sự kiện nhận tin được ghép với lượt gửi theo `tracking_id`; sự kiện về hạn mức, mẫu tin được ghép theo mã OA và mã mẫu trong thân sự kiện.
- **Mô hình B** (nếu phải làm): trang kết nối hiện hai địa chỉ kèm nút sao chép để khách dán vào Zalo App của họ; chữ ký được kiểm bằng khoá của đúng App đó (tìm theo `app_id` trong sự kiện).
- Nếu Zalo đòi xác minh tên miền (điểm 7 mục 1.11): Web và API là cùng một ứng dụng trên `agent.akabiz.net`, nên đặt được tệp hoặc thẻ xác minh ở trang gốc.
- Xử lý một sự kiện: kiểm chữ ký trên nguyên văn thân request → ghi vào hộp thư thô (chống lặp) → trả 200 ngay (Zalo đòi trong 2 giây) → một vòng nền áp sự kiện vào sổ lượt gửi, kết quả, hạn mức OA, mẫu tin. Phần bảo vệ ở mục 4.15.
- Theo dõi: trang tài khoản Zalo OA hiện giờ nhận sự kiện gần nhất. OA đang gửi mà quá 30 phút không có sự kiện nào về thì báo cho akaBiz (ở mô hình A, webhook hỏng là lỗi phía akaBiz, khách không sửa được); trong lúc đó trạng thái tin vẫn được cập nhật bằng đường hỏi lại ở mục 4.10.

### 4.17 Bảng tổng hợp màn hình và thành phần

**Khách dùng:**

| Thành phần | Có gì | Ở đâu | Đợt | Mục |
|---|---|---|---|---|
| Kết nối Zalo OA | Thêm tài khoản "Zalo OA", danh sách việc phải có sẵn, bấm "Kết nối OA", cho phép trên Zalo, trang báo kết quả | Web; Desktop mở trình duyệt của máy | 1 | 4.3 |
| Trang tài khoản Zalo OA | Trạng thái kết nối, hạn mức hôm nay, chất lượng, số mẫu, giờ nhận sự kiện gần nhất, Kết nối lại, Ngắt kết nối | Web; Desktop xem trong trang Tài khoản | 1 | 4.3 |
| Trang "Mẫu tin ZBS" | Danh sách, lọc, chi tiết, xem trước, tham số, đơn giá, đồng bộ, tải file mẫu | Web; Desktop mở trang Web nhúng | 1 | 4.5 |
| Tạo / sửa mẫu tin | Làm trên trang của Zalo, akaAgent có nút dẫn sang | Trang của Zalo | Sau | 4.5 |
| Form chiến dịch | Chọn OA, chọn mẫu, gán tham số, người nhận, lịch, giới hạn, tốc độ, xác nhận chi phí | Web; Desktop mở trang Web nhúng | 1 | 4.6 |
| Nhập người nhận | File Excel / CSV hoặc dán, kiểm từng dòng theo luật của mẫu, lý do loại và cách sửa, lọc trùng | Trong form | 1 | 4.6, 4.7 |
| Gửi thử | Gửi tới số của admin OA trước khi chạy thật | Trong form | 1 (tuỳ kết quả đợt 0) | 4.6 |
| Quản lý chiến dịch | Danh sách, tạm dừng / chạy tiếp / xoá, sửa, thêm data, lý do đang chờ, tiến trình | Web, Desktop | 1 | 4.8, 4.13 |
| Trạng thái tin và kết quả gửi | Từng người: thành công, Đã nhận, Chưa tới máy, thất bại kèm lý do; các số tổng của chiến dịch | Web, Desktop | 1 | 4.10 |
| Báo cáo và chi phí ước tính | Theo chiến dịch, theo thao tác "Gửi tin ZBS" | Web, Desktop | 1 | 4.10, 4.13 |
| Danh sách từ chối theo OA | Người chặn OA, người từ chối loại tin, số không có Zalo; xem và gỡ | Web | 1 | 4.12 |
| Thông báo | Chiến dịch xong, bị tạm dừng, OA mất kết nối | Trung tâm thông báo sẵn có | 1 | 4.13 |
| Đánh giá của khách, lượt bấm nút | Lưu từ webhook | Lưu ở đợt 1, màn hình ở đợt 2 | 1 / 2 | 4.10 |
| Form Desktop riêng, iOS | Tạo và xem chiến dịch không qua trang Web nhúng | Desktop, iOS | 2 | 9 |
| Người nhận từ Nhóm data / Google Sheet, lặp lại, chống gửi lặp N ngày | | Web, Desktop | 2 | 4.7, 4.12 |
| Gửi qua UID, gửi theo sự kiện, Public API | | | Sau | 3 |

**Máy chủ (khách không thấy):**

| Thành phần | Việc | Đợt | Mục |
|---|---|---|---|
| Địa chỉ callback cấp quyền | Đổi mã lấy token, tạo tài khoản Zalo OA | 1 | 4.3, 4.16 |
| Địa chỉ webhook | Nhận sự kiện của Zalo, kiểm chữ ký, trả lời trong 2 giây | 1 | 4.15, 4.16 |
| Giữ và gia hạn token | Mã hoá, gia hạn mỗi ngày, phát hiện mất quyền | 1 | 4.4 |
| Đồng bộ mẫu tin, hạn mức, chất lượng | Theo lịch, theo webhook, khi khách bấm | 1 | 4.5, 4.9 |
| Bộ gửi theo lô | Nhận lô, gọi Zalo, báo lô; khung giờ, giờ cấm, tốc độ, hạn mức, hết tiền | 1 | 4.8, 4.9 |
| Cập nhật trạng thái tin | Webhook là chính, hỏi lại Zalo là dự phòng, đối soát tin không rõ kết quả | 1 | 4.10 |
| Xử lý mã lỗi | Bảng mã Zalo → câu cho khách + cách xử lý, sửa bằng dữ liệu | 1 | 4.11, Phụ lục A |
| Chống gửi trùng | Sổ lượt gửi, `tracking_id` duy nhất | 1 | 4.12 |
| Dọn dữ liệu | Sổ lượt gửi 90 ngày, hộp thư webhook 7 ngày | 1 | 4.15 |

**akaBiz vận hành:**

| Thành phần | Việc | Đợt | Mục |
|---|---|---|---|
| Công tắc | Mở theo tổ chức, tắt nhanh bộ gửi, giờ cấm, tốc độ trần | 1 | 4.14, 5 |
| Theo dõi | OA đã kết nối, lượng gửi, tỉ lệ lỗi theo OA, mã lỗi lạ, webhook có về không | 1: script chỉ đọc; 2: trang quản trị | 9 |

## 5. Thay đổi DB dự kiến

Chỉ thêm đối tượng mới, trừ ba chỗ vá nhỏ ở cuối. Số migration chọn ngay trước lúc viết (sổ đang ở khoảng V766). Mọi bản có bảng / hàm / trigger apply **ngoài giờ làm việc**, gộp lại.

| Đối tượng | Nội dung |
|---|---|
| `auto_zalo_oa_apps` | Zalo App: AppID, thuộc hệ thống hay tổ chức, trạng thái. Không chứa khoá bí mật. |
| `auto_zalo_oa_connections` | Một dòng mỗi tài khoản Zalo OA: mã OA, tên, App, trạng thái token, hạn token, hạn mức ngày / còn lại, chất lượng, thời gian chờ của OA + lý do. Duy nhất theo (App, mã OA). |
| `private.auto_zalo_oa_tokens` | Token đã mã hoá, phiên bản khoá, dòng thuê gia hạn. |
| `private.auto_zalo_oauth_states` | `state`, `code_verifier` đã mã hoá, nhân viên, tổ chức, hạn dùng. |
| `auto_zbs_templates` | Mẫu tin theo tài khoản (mục 4.5). |
| `auto_zbs_messages` | Sổ lượt gửi: `tracking_id` (duy nhất), dòng data, chiến dịch, tài khoản, lượt, trạng thái (đang gửi / Zalo đã nhận / đã tới máy / chưa tới máy / lỗi / không rõ), `msg_id`, giờ gửi, giờ nhận, mã lỗi, số lần đã hỏi lại trạng thái. Chỉ mục theo dòng data, theo `msg_id`. Dọn sau 90 ngày. |
| `auto_zbs_campaign_state` | Trạng thái chạy của chiến dịch: chờ tới lúc nào, lý do, chuỗi lỗi, số đã gửi hôm nay. Tránh thêm cột vào `auto_campaigns`. |
| `auto_zbs_suppressions` | Danh sách từ chối theo OA (mục 4.12). |
| `auto_zbs_feedback` | Đánh giá và lượt bấm nút từ webhook. |
| `private.auto_zbs_error_rules` | Bảng xử lý mã lỗi (Phụ lục A). |
| `private.auto_zbs_webhook_events` | Hộp thư thô của webhook, chống lặp, dọn sau 7 ngày. |
| Dữ liệu danh mục | `auto_campaign_actions` thêm `zbs_send` (`flatform_type = 'zalo_oa'`, `is_active = false`); `auto_account_actions` thêm `zbs_send`; loại data nhận là SĐT; các trạng thái kết quả của thao tác; mã lỗi công khai ZBxx trong `auto_error`; sự kiện `zbs.delivered` (Đã nhận) và `zbs.undelivered` (Chưa tới máy) trong `auto_status_event_rules`. |
| Thiết lập | `zbs.campaigns`, `zbs.runner` (bật / tắt, nhịp, cỡ lô, tốc độ trần, thời gian chờ đối soát, nhịp và trần hỏi lại trạng thái tin), `zbs.quiet_hours`, `zbs.limits`. |
| RPC (chỉ `service_role`) | `aka_agent_zbs_control(staff, org, action, payload)` cho màn hình (tài khoản, mẫu, từ chối, trạng thái); `aka_agent_zbs_runner(action, payload)` cho bộ gửi (nhận lô, báo lô, đối soát, dọn); `aka_agent_zbs_webhook(events)`; tạo / sửa / thêm data chiến dịch ZBS theo mẫu V696 của Facebook. Desktop đi qua API Web, không gọi thẳng các RPC này. |
| **Vá hàm đang có** | (1) hai hàm kiểm quyền tài khoản nhận `zalo_oa`; (2) hàm cổng bảo trì đầu ngày miễn `zbs_send` như đã miễn SMS (phòng xa, vì thiết kế đã không để chiến dịch ở `đang chạy`); (3) các hàm đọc dùng danh sách thao tác viết cứng mà màn hình ZBS cần (rà lúc làm). |

## 6. Thay đổi code theo repo

**akaAgentWebApp (phần lớn công việc):**

- `apps/api`: module mới `zalo-oa` (OAuth, token, đồng bộ mẫu, webhook với bộ đọc thân request riêng để giữ nguyên văn) và `zbs` (bộ gửi theo khuôn `proxyCheck.scheduler.ts`, route điều khiển, route cho Desktop dưới `/api/aka-agent/desktop/v1/zbs/*`); đăng ký plugin ở `apps/api/src/app.ts`; máy khách HTTP gọi Zalo có hạn chờ và phân loại lỗi.
- `packages/control-api`: hợp đồng dùng chung (kiểu tài khoản OA, mẫu, cách gán tham số, mã lỗi → câu), luật kiểm tham số (dùng chung cho form và bộ gửi), năng lực mới trong `CapabilityKey`.
- `packages/campaign-core`: dựng `template_data` từ dòng data (dùng lại bộ điền biến), kiểm file nhập cho ZBS, lý do loại dòng mới.
- `apps/web`: trang tài khoản Zalo OA, trang "Mẫu tin ZBS", form chiến dịch ZBS (theo cấu trúc `features/facebookForm`), kết quả, danh sách từ chối, chế độ nhúng `?embed=desktop`.
- `apps/mobile` (đợt 2): xem tài khoản OA, chiến dịch, kết quả; tạo chiến dịch sau.

**akaAgent (Desktop):**

- Nhận biết nền tảng `zalo_oa`: `entitlementRepository.ts` (không bỏ tài khoản, không coi loại chiến dịch là Facebook), `types.ts`, `accountLabels.ts`, `AccountPanel.tsx` (nhóm "Zalo OA", nút Kết nối mở trình duyệt), `campaignActionDescriptors.ts` (tên thao tác, tab Hành động, giới hạn lượt).
- Bộ lập lịch bỏ qua chiến dịch `zbs_send` (thêm vào danh sách "nơi khác gửi" cạnh SMS ở `campaignRepository.ts`), "Lý do đang chờ" đọc trạng thái bộ gửi qua API.
- Menu "Thêm chiến dịch" có "Zalo - ZBS - Gửi tin nhắn": mở form Web nhúng (dùng lại `journeyWebService.ts`). Danh sách chiến dịch, Kết quả chạy, Báo cáo, tạm dừng / chạy tiếp hoạt động như chiến dịch khác.
- Không thêm IPC giữ token; không gọi Zalo từ Desktop.

**akaAgentChatApi:** không đổi (theo cách 1).

**SqlServerDashboard (CRM):** không đổi trong đợt 1. Nếu bán thành sản phẩm riêng thì thêm sản phẩm ở CRM.

## 7. Tương thích bản app cũ và bẫy đã biết

| Bẫy | Cách tránh |
|---|---|
| Desktop cũ coi loại chiến dịch nền tảng lạ là Facebook | `auto_campaign_actions.is_active = false`; form mới đọc theo công tắc `zbs.campaigns` |
| Desktop cũ bỏ tài khoản nền tảng lạ | Chấp nhận: bản cũ không thấy tài khoản Zalo OA; chiến dịch vẫn chạy vì máy chủ gửi |
| Cổng bảo trì đầu ngày đóng cả nhân viên khi có chiến dịch `đang chạy` ngày cũ | Chiến dịch ZBS không bao giờ `đang chạy`; vá thêm hàm cổng cho chắc |
| Bảo trì lịch đầu ngày của Desktop dời `schedule` của chiến dịch hằng ngày | Lịch ZBS dùng đúng nghĩa cột sẵn có nên bị dời vẫn đúng (mục 4.9) |
| Hàm dọn "dừng đột ngột" của Desktop / App Server đóng dòng data `đang chạy` | Dòng data ZBS không chuyển `đang chạy`; giữ chỗ bằng sổ lượt gửi |
| `create_control_campaign` chỉ nhận `zalo` / `sms` | RPC tạo / sửa riêng cho ZBS |
| Đăng nhập Web đòi năng lực Zalo hoặc SMS | Đợt thử gắn với gói Zalo; bán riêng thì phải sửa bước đăng nhập |
| Danh sách thao tác viết cứng ở báo cáo, giới hạn lượt, "Sau khi chạy", thông báo, Quy trình, định tuyến Nhóm data | Rà và thêm `zbs_send` ở từng chỗ cần cho đợt 1; chỗ thuộc đợt 2 ghi lại |
| Trigger trên `auto_campaigns`, `auto_campaign_input_data`, `auto_campaign_details` chạy cho mọi dòng | Chạy thử dòng ZBS trên PostgreSQL cục bộ dựng từ thân production trước khi apply; đo chi phí ghi 20.000 kết quả |
| Lượng ghi `auto_campaign_details` (đo giữa tháng 11/2026: bảng 35 GB, khoảng 240 nghìn dòng mới mỗi ngày): mười OA gửi hết 20.000 tin/ngày là tăng gần gấp đôi | Ghi theo lô; công tắc tắt "Đã nhận"; đo ở đợt 1 trước khi mở rộng; cần thì bàn tiếp việc dọn lịch sử |
| Refresh token dùng một lần | Gia hạn tập trung có khoá (mục 4.4); không bao giờ gia hạn từ hai nơi |
| Khách cấp quyền lại cho cùng App ở nơi khác (ví dụ kết nối cùng OA vào tổ chức thứ hai) | Chặn theo (App, mã OA) duy nhất; khi gia hạn bị từ chối thì báo "kết nối lại" |
| Deploy API Web giữa lúc gửi | Dừng nhận lô, chờ lô đang bay; phần còn lại đi đường "không rõ kết quả", không gửi lại |
| DDL làm PostgREST nạp lại schema | Apply ngoài giờ làm việc, gộp một đêm |
| Hỏi đáp chiến dịch từ chối nền tảng lạ | Ẩn nút với chiến dịch ZBS ở đợt 1 |

## 8. Kiểm thử

- **Máy Zalo giả** (máy chủ HTTP cục bộ): làm đúng API gửi, token, mẫu, hạn mức; tiêm lỗi theo mã, trả chậm, cắt kết nối trước / sau khi nhận yêu cầu, trả 5xx; đếm số tin theo `tracking_id` và theo SĐT. Bất biến: **mỗi dòng data tối đa một tin được Zalo giả nhận**, kể cả khi giết tiến trình giữa lúc gửi, hai bộ gửi cùng chạy, DB mất câu trả lời.
- **SQL trên PostgreSQL cục bộ**: nhận lô / báo lô với hai phiên giành nhau; giờ cấm, khung giờ, qua nửa đêm (đồng hồ giả); hạn mức; chuỗi lỗi; hoàn thành; thêm data vào chiến dịch đang gửi và đã xong; apply / gỡ migration; quyền (`anon`, `authenticated`, `aka_agent_desktop` không đọc được token).
- **Token**: hai nơi gia hạn cùng lúc (chỉ một lời gọi tới Zalo), gia hạn hỏng mạng, bị thu hồi, đồng hồ lệch.
- **Webhook**: chữ ký đúng / sai / thân bị đổi một byte, sự kiện lặp, sự kiện tới trước khi báo lô xong, sự kiện của `tracking_id` lạ; webhook không về thì trạng thái vẫn lên nhờ đường hỏi lại; hết thời hạn của mẫu thì thành "Chưa tới máy".
- **Tham số**: mọi kiểu ở mục 1.4 với giá trị biên (độ dài, số, ngày, URL, ký tự tiếng Việt, emoji, ô Excel dạng số / ngày).
- **Tải**: 100.000 dòng, đo tốc độ, số lời gọi DB, thời gian mỗi lô, chi phí trigger của `auto_campaign_details` với thân trigger production.
- **Giao diện**: form Web bằng Playwright (chọn mẫu, gán tham số, nhập file sai, xác nhận chi phí), form nhúng trong Desktop.
- **Tương thích**: mở bản Desktop đang phát hành với một nhân viên có tài khoản Zalo OA và chiến dịch ZBS: danh sách không lỗi, bộ lập lịch không đụng, bảo trì đầu ngày không đóng cổng; bộ kịch bản engine v2 cho kết quả như trước.
- **Thật**: OA thật ở chế độ development; sau đó vài tin thật tới số của anh (mỗi tin 200–300 đ, em hỏi anh trước khi gửi).

## 9. Các đợt và thứ tự đưa lên

**Đợt 0: xác minh và chốt** (không code sản phẩm)

1. Anh chốt các câu ở mục 11.
2. Có OA đã xác thực + tài khoản ZBS có tiền + Zalo App của akaBiz; xin Zalo duyệt các nhóm quyền.
3. Thử bằng tay (công cụ API của Zalo hoặc script nhỏ ngoài repo): cấp quyền OAuth, đổi và gia hạn token, đọc danh sách và chi tiết mẫu, gửi development, gửi 1 tin thật, nhận webhook.
4. Trả lời 9 điểm ở mục 1.11, nhất là điểm 1 và 2 (quyết định mô hình A hay B).
5. Đo tốc độ gọi API Zalo chịu được với một OA thử.
6. Cập nhật phương án theo kết quả.

**Đợt 1: DB + API + Web, Desktop xem và mở form nhúng**

Thứ tự đưa lên: migration (đêm) → đặt secret Fly → deploy API với bộ gửi tắt → khai callback và webhook trên Zalo for Developers → mở `zbs.campaigns` cho tổ chức 1 → kết nối OA thật, gửi development → bật bộ gửi → gửi thật vài tin → deploy Web → build Desktop → mở cho vài khách chọn trước → mở rộng.

**Đợt 2:** form Desktop riêng, iOS, Nhóm data và Google Sheet làm nguồn, lặp lại, chống gửi lặp N ngày, màn hình đánh giá của khách, trang quản trị ZBS cho akaBiz.

**Sau đó:** gửi qua UID, bước "Gửi ZBS" trong Quy trình tự động và Bot sự kiện, Public API gửi theo sự kiện, mô hình B, tạo mẫu trong app.

## 10. Rủi ro

| Rủi ro | Mức | Giảm bằng |
|---|---|---|
| Zalo không duyệt quyền cho App của akaBiz, hoặc mẫu của khách không gửi được qua App bên thứ ba (-117) | Cao, quyết định mô hình | Đợt 0 thử trước khi code; thiết kế sẵn mô hình B |
| Gửi nhầm danh sách / gửi trùng làm khách mất tiền thật | Cao | Xác nhận chi phí trước khi lưu, giới hạn ngày, gửi thử, sổ lượt gửi, không gửi lại khi không rõ kết quả |
| Khách dùng để nhắn người lạ, bị báo xấu, OA bị hạ hạn mức / tắt mẫu | Trung bình | Câu nhắc và ô xác nhận trong form, hiện chất lượng OA, dừng chiến dịch khi mẫu bị tắt |
| App của akaBiz bị Zalo khoá thì mọi khách dừng | Trung bình | Tuân thủ quy định, theo dõi tỉ lệ lỗi theo OA, có đường sang mô hình B |
| Giới hạn tốc độ của Zalo không công bố | Trung bình | Mặc định thận trọng, tốc độ là thiết lập, đo ở đợt 0, lùi tốc độ khi gặp lỗi quá tải |
| Lượng ghi vào `auto_campaign_details` làm DB nặng | Trung bình | Ghi theo lô, đo trước, công tắc "Đã nhận", mở khách theo đợt |
| API Web khởi động lại giữa lúc gửi | Thấp | Dừng êm; phần dở đi đường "không rõ", đối soát bằng webhook |
| Zalo đổi chính sách (hạn mức đã đổi trong 2026, API tạo mẫu "đang đánh giá lại") | Thấp | Hạn mức, giờ cấm, cách xử lý mã lỗi đều là dữ liệu sửa được |
| Token mất do khách cấp quyền lại ở nơi khác | Thấp | Báo "kết nối lại", chiến dịch chờ chứ không mất data |

## 11. Câu chờ anh chốt

1. **Zalo App**: làm mô hình A (một App của akaBiz) như đề xuất? akaBiz đã có Zalo App nào được duyệt quyền ZNS / ZBS chưa, và có OA + tài khoản ZBS nào em dùng để thử không?
2. **Bộ chạy**: bộ gửi riêng trong API Web (cách 1) hay đưa vào engine v2 (cách 2)?
3. **Mặt làm việc đợt 1**: Web làm trước, Desktop mở form Web nhúng (đề xuất), hay phải có form Desktop riêng ngay?
4. **iOS**: để đợt 2 được không?
5. **Bán thế nào**: kèm gói Zalo hiện có, hay sản phẩm riêng? Tài khoản Zalo OA có chiếm suất tài khoản không? Tổ chức nào thử đầu tiên?
6. **Tiền tin nhắn**: khách trả thẳng cho Zalo, akaBiz không bán lại tin (đề xuất). Anh có định làm đại lý ZBS không?
7. **Mặc định**: khung giờ gửi 08:00–21:00, tốc độ Vừa (5 tin/giây mỗi OA), chặn cứng 22:00–07:00. Được không?
8. **"Đã nhận"**: ghi vào kết quả từng người (đề xuất, có công tắc tắt)? Tin Zalo đã nhận nhưng không tới máy trong thời hạn của mẫu: giữ "thành công" kèm "Chưa tới máy" (đề xuất), hay đổi thành "thất bại"?
9. **Ô xác nhận** "Danh sách này là khách đã giao dịch với doanh nghiệp tôi": bắt buộc tích mới lưu được?
10. **Thứ tự sau đợt 1**: gửi qua UID, gửi theo sự kiện (Quy trình tự động / Public API), Nhóm data làm nguồn: cái nào trước?
11. **Tên**: loại chiến dịch "Zalo - ZBS - Gửi tin nhắn" (theo anh), loại tài khoản "Zalo OA", thao tác "Gửi tin ZBS". Được không?
12. **Câu cho khách** ở Phụ lục B: em mới nháp, anh duyệt từng câu khi tới lúc code.

## Phụ lục A. Bảng mã lỗi Zalo và cách xử lý đề xuất

"Đóng dòng" = dòng data `hoàn thành` kèm lý do, không gửi lại. "Về hàng đợi" = dòng data vẫn `chờ xử lý`, sẽ gửi khi hết lý do chờ. Câu cho khách là bản nháp.

**Do người nhận (đóng dòng, chiến dịch chạy tiếp, không tính vào chuỗi lỗi):**

| Mã Zalo | Ý nghĩa | Câu nháp | Thêm |
|---|---|---|---|
| -108 | SĐT không hợp lệ | Số điện thoại không hợp lệ | |
| -118 | Tài khoản Zalo không tồn tại | Số này chưa dùng Zalo | Vào danh sách từ chối 30 ngày |
| -110 | Bản Zalo của người nhận không hỗ trợ | Zalo của người nhận chưa hỗ trợ loại tin này | |
| -139 | Người nhận từ chối loại mẫu này | Người nhận đã tắt nhận loại tin này | Vào danh sách từ chối |
| -141 | Người nhận chặn OA | Người nhận đã chặn OA | Vào danh sách từ chối |
| -140 | Người nhận không đủ điều kiện nhận theo chính sách | Zalo không cho gửi tin này tới người nhận | |
| -1471, -1472 | Người nhận đã đủ số tin hậu mãi trong tháng / ngày | Người nhận đã nhận đủ tin hậu mãi tháng này / hôm nay | |

**Do dữ liệu của dòng (đóng dòng; tính vào chuỗi lỗi vì thường là gán tham số sai cho cả danh sách):**

| Mã Zalo | Ý nghĩa | Câu nháp |
|---|---|---|
| -1121 | Tham số quá dài | "<tên tham số>" dài quá giới hạn của mẫu tin |
| -1122, -111 | Thiếu tham số / không có dữ liệu | Thiếu "<tên tham số>" |
| -1124, -116, -132, -112 | Tham số sai định dạng / không hợp lệ | "<tên tham số>" không đúng định dạng của mẫu tin |
| -1123 | Không tạo được mã QR của mẫu | Dữ liệu của dòng không tạo được mã QR cho mẫu tin |
| -113, -1131 | Sai dữ liệu nút | Đường dẫn của nút không đúng với mẫu tin |

Phần lớn các lỗi này app chặn được từ lúc nhập data (mục 4.6), nên lúc gửi chỉ còn gặp khi mẫu bị sửa sau khi tạo chiến dịch.

**Phải chờ (dòng về hàng đợi, chiến dịch hoặc OA chờ, không tạm dừng):**

| Mã Zalo | Ý nghĩa | Chờ tới |
|---|---|---|
| -133 | Giờ cấm 22:00–07:00 | 07:00 |
| -144 | Hết hạn mức ngày của OA | Đầu ngày hôm sau (trong khung giờ gửi) |
| -147 | Hết hạn mức ngày của mẫu | Đầu ngày hôm sau, chỉ chiến dịch dùng mẫu đó |
| -1441 | Hết hạn mức hậu mãi tháng của OA | Đầu tháng sau; ghi chú nêu rõ |
| -124, -1241 | Token không hợp lệ | Gia hạn token một lần; vẫn lỗi thì OA về "chưa kết nối" |

**Phải dừng (dòng về hàng đợi, tạm dừng chiến dịch ngay, khách phải xử lý):**

| Mã Zalo | Ý nghĩa | Câu nháp trong ghi chú |
|---|---|---|
| -115, -137 | Hết tiền / trừ tiền thất bại | Tài khoản ZBS của OA đã hết tiền. Nạp tiền rồi bấm Tiếp tục. |
| -131, -109 | Mẫu chưa duyệt / mã mẫu sai | Mẫu tin không còn dùng được. Chọn mẫu khác. |
| -117 | OA / App không có quyền dùng mẫu | OA chưa cho phép akaAgent dùng mẫu tin này. |
| -145 | OA không được gửi loại nội dung này | Zalo chưa cho OA gửi loại tin này. |
| -135, -120 | OA chưa xác thực / chưa có gói | OA chưa đủ điều kiện gửi tin ZBS. |
| -1351 | OA bị khoá do vi phạm | OA đang bị Zalo khoá gửi tin. |
| -136 | Cần kết nối với tài khoản ZBS (tài liệu ghi "Ứng dụng cần kết nối với ZBS Account") | OA chưa sẵn sàng gửi tin ZBS: kiểm tra liên kết với tài khoản ZBS. |
| -1202 | OA không có quyền dùng ảnh / logo của mẫu | Mẫu tin dùng ảnh mà OA chưa có quyền dùng. Chọn mẫu khác. |
| -138, -1381 | App thiếu quyền | OA chưa cấp đủ quyền cho akaAgent. Kết nối lại OA và chọn đủ quyền. |
| -101, -103, -104, -125 | App không hợp lệ / chưa kích hoạt / sai khoá bí mật / sai mã OA | (lỗi phía akaBiz ở mô hình A: báo quản trị, khách thấy "Tạm thời chưa gửi được") |
| -106, -107, -121, -122, -130 | Yêu cầu sai (phương thức, thân request, quá 100.000 ký tự) | (lỗi của chính akaAgent: báo quản trị, dừng chiến dịch, khách thấy "Tạm thời chưa gửi được") |

**Không rõ kết quả (không gửi lại, đối soát bằng webhook):** hết giờ chờ, HTTP 5xx, -100 (lỗi không xác định), mã lạ sau khi yêu cầu đã gửi đi.

**Chỉ gặp ở tính năng chưa làm trong đợt đầu:** -126, -127 (chế độ development, chỉ nút Gửi thử gặp), -142, -143 (RSA), -148 đến -150 và -1491 (journey), -151, -152 (mã hoá đầu cuối), -161, -162 (`sending_mode`), -249 (mẫu không hỗ trợ gửi qua UID), -1091, -1132, -153, -158 đến -160 (API tạo / sửa mẫu, tải ảnh). Gặp ngoài dự kiến thì xử lý như mã lạ và ghi lại.

## Phụ lục B. Câu cho khách (bản nháp, chờ anh duyệt)

- Tên loại chiến dịch: "Zalo - ZBS - Gửi tin nhắn".
- Mô tả ngắn dưới tên: "Gửi tin theo mẫu đã duyệt từ Zalo OA tới số điện thoại của khách cũ. Zalo tính tiền theo từng tin."
- Trước khi kết nối: "Để gửi tin ZBS, anh/chị cần: Zalo OA đã xác thực, tài khoản ZBS đã nạp tiền, và ít nhất một mẫu tin đã được Zalo duyệt."
- Kết nối xong: "Đã kết nối OA <tên>."
- Mất kết nối: "OA <tên> đã mất kết nối với akaAgent. Bấm Kết nối lại để gửi tiếp."
- Xác nhận chi phí: "Dự kiến gửi N tin × G đ = T đ (chưa VAT), trừ vào tài khoản ZBS của OA <tên>. Zalo chỉ tính tiền những tin tới máy người nhận."
- Ô xác nhận: "Danh sách này là khách đã giao dịch với doanh nghiệp tôi."
- Nhắc dưới ô chọn mẫu Hậu mãi: "Mỗi người nhận tối đa 1 tin hậu mãi mỗi ngày từ OA này."
- Ghi chú chờ: "⏳ Hết hạn mức gửi hôm nay của OA, gửi tiếp lúc <giờ> ngày mai." / "⏳ Ngoài giờ gửi, gửi tiếp lúc <giờ>." / "⏳ Zalo không cho gửi từ 22:00 đến 07:00, gửi tiếp lúc 07:00."
- Không rõ kết quả: "Chưa xác nhận được tin đã gửi, không gửi lại để tránh trùng."
- Tiến trình: "💬 Đã gửi N tin: A thành công, B thất bại."

## Phụ lục C. Tài liệu đã đọc (12/12/2026)

developers.zalo.me/docs:

- `zbs-template-message/gui-tin-template-qua-sdt/api-gui-tin-qua-sdt/api-gui-tin` (link anh gửi), cùng nhóm: development mode, hash phone, RSA, journey.
- `zbs-template-message/gui-tin-template-qua-sdt/api-truy-xuat-thong-tin-gui-tin-qua-sdt/*`: trạng thái, quota, chất lượng, loại nội dung được phép.
- `zbs-template-message/gui-tin-template-qua-sdt/webhook-gui-tin-qua-sdt/*`: người dùng nhận tin, thay đổi hạn mức, journey.
- `zbs-template-message/quan-ly-template/*`: giới thiệu mẫu, thành phần, API danh sách / chi tiết / dữ liệu mẫu / tạo / sửa / tải ảnh / đánh giá / phản hồi nhanh, webhook trạng thái và chất lượng mẫu.
- `zbs-template-message/gui-tin-template-qua-uid/*`: API, quy định, webhook.
- `zbs-template-message/bang-ma-loi`, `zbs-template-message/bat-dau/*` (giới thiệu, nhóm quyền), `zbs-template-message/phu-luc/*` (chất lượng và quyền lợi gửi, BIN code).
- `official-account/bat-dau/xac-thuc-va-uy-quyen-cho-ung-dung-new`, `official-account/webhook/tong-quan`.

zalo.solutions/business-message:

- `guidelines`: lộ trình bắt đầu, gửi API, cơ chế tính giá, uỷ quyền OA cho ứng dụng, liên kết OA vào tài khoản ZBS, liên kết ứng dụng vào tài khoản ZBS, quản lý danh sách liên kết, cài đặt kỹ thuật trong mẫu, định dạng dữ liệu tham số, quy định kiểm duyệt mẫu, báo xấu, gửi theo chiến dịch không cần API, trang quy định hạn mức và chất lượng (bản mới).
- `pricing`, `partners`.
