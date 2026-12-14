# Khách hàng cũ cho chiến dịch Nhắn tin theo SĐT

Ngày 14/12/2026. Đã áp dụng DB trên akachat. Chưa phát hành ứng dụng trong đợt này. [Danh sách câu chữ đã duyệt 14/12/2026](OLD_PHONE_CUSTOMER_COPY.md).

## Biên nhận V780

- Sổ production `cgjbsmqtfhqvttudyjzq` ghi `20261214081702 / migration_v780_old_phone_customers`, lúc 15:17:02 giờ Việt Nam ngày 14/12/2026. Đã áp dụng riêng [V780](../migrations/migration_v780_old_phone_customers.sql) trong giờ làm việc theo xác nhận của chủ dự án sau khi thông báo tác động nạp lại schema PostgREST. Không áp dụng lại.
- SHA-256 của file SQL từ `a4c1ab51` là `d20c13a807950a9df5ca5a0cd2cd5c636bc5845ad698695079db7de0e9c284f0`. Ba hàm đều mới. Hậu kiểm `pg_get_functiondef`, chủ sở hữu, quyền, chế độ và cấu hình khớp bảng bên dưới. Năm hàm hiện có giữ nguyên định nghĩa và thuộc tính.
- Giao dịch chỉ đọc trên production kết thúc bằng `ROLLBACK`. Cả `service_role` và `aka_agent_desktop` đọc danh mục và cùng một chiến dịch, mỗi vai trò trả 4 lượt thành công, 4 SĐT hợp lệ, 1 chiến dịch có khách, 1 chiến dịch hoàn tất, không có trường UID. Cả hai từ chối sai tổ chức và 91 ngày. Desktop từ chối sai nhân viên. Đã kiểm quyền hiệu lực của 5 vai trò trên cả 3 hàm. Chỉ lưu số đếm.
- Kiểm tra trực tiếp tại DB. Không chạy chiến dịch, gửi tin, triển khai API hoặc Web hay phát hành ứng dụng.

## Quyết định về RPC

Đã đọc `docs/CAMPAIGN_SENT_CUSTOMER_AGENT.md` của akaAgentWebApp và đối chiếu `pg_get_functiondef` trên akachat `cgjbsmqtfhqvttudyjzq` trước khi viết SQL. Thân hàm đang dùng khớp với `scripts/sql/campaign-sent-customer-agent/migration_campaign_sent_customer_filter.sql` của WebApp. Giữ nguyên cả hai hàm và các bản vá hiện có.

| Chữ ký production | MD5 trước và sau | Hợp đồng đang dùng |
| --- | --- | --- |
| `public.aka_agent_read_zalo_sent_customer_filter_v1(bigint,bigint,text,text,jsonb)` | `8c40cc39a2a6a96c36e59ef18fbe0bde` | postgres, STABLE, DEFINER, search_path pg_catalog và pg_temp, 55s, jit off. Chỉ postgres và service_role |
| `private.zalo_sent_customer_rows_v1(bigint,bigint,jsonb,timestamptz,timestamptz,timestamptz,boolean)` | `716462ed3f5a3f26e67f1b0d983cf1d3` | postgres, STABLE, INVOKER, search_path pg_catalog và pg_temp, jit off, force_custom_plan. Chỉ postgres |

Agent chọn khách hàng dùng UID của một tài khoản làm định danh, có độ phủ lịch sử, trạng thái khác thành công, loại trừ người từ chối, giới hạn lịch sử và tối đa 5.000 người nhận. Cấp thêm quyền Desktop hoặc thay đổi cách phân nhóm, đường đọc và giới hạn sẽ đổi hợp đồng này. V780 tạo RPC riêng để đọc nhiều tài khoản, duyệt từng chiến dịch và phân trang theo lượt đã nhắn thành công.

Đã kiểm sổ `supabase_migrations.schema_migrations` và lịch sử SQL các nhánh local, remote của hai repo. V779 là số cao nhất tìm thấy lúc bắt đầu, V780 chưa dùng tại thời điểm kiểm trước khi áp dụng. Cả ba tên dưới đây đều chưa tồn tại trên production lúc đó. [Migration](../migrations/migration_v780_old_phone_customers.sql) dừng nếu có tên trùng, thiếu chỉ mục hợp lệ hoặc MD5 phụ thuộc khác bản đã đối chiếu.

| Chữ ký mới | MD5 đích và thực tế theo pg_get_functiondef trên PG 17 |
| --- | --- |
| `private.old_phone_sources_v1(bigint,bigint,jsonb)` | `9e855922c51b42c95761a439ae99e1dd` |
| `public.aka_agent_old_phone_campaigns_v1(bigint,bigint,jsonb)` | `3ad09b27766ed5aa0c0749f7c558ddc1` |
| `public.aka_agent_old_phone_batch_v1(bigint,bigint,jsonb)` | `3480867c84171ab50a980d998baca20c` |

Trước khi áp dụng, ba chữ ký mới chưa có MD5 nguồn trên production. MD5 của bản cục bộ trước khi sửa bộ đếm trong `public.aka_agent_old_phone_batch_v1(bigint,bigint,jsonb)` là `cc213b46e9593367b5bb87bc8411d3ef`. MD5 mới ở bảng trên. Chỉ thay đổi thân hàm đọc theo lượt, cập nhật kiểm tra sau khi tạo và kiểm tra trước khi gỡ. Quyền, chủ sở hữu và thời hạn giữ nguyên.

Chủ sở hữu postgres, STABLE, SECURITY INVOKER, search_path pg_catalog và pg_temp, statement_timeout 60s, jit off. EXECUTE cho chủ sở hữu, aka_agent_desktop và service_role. Hậu kiểm cả quyền hiệu lực của anon, authenticated và aka_agent_chat_api. Phiên Desktop đối chiếu staff từ JWT, giữ RLS. API lấy staff và tổ chức từ phiên đã có quyền quản lý Zalo. Mỗi lượt đọc kiểm lại tài khoản, tổ chức và phạm vi ứng dụng.

| Phụ thuộc giữ nguyên | MD5 nguồn | Quyền và thuộc tính đã đọc |
| --- | --- | --- |
| `public.normalize_phone(text)` | `f6ccb574895043480e6523193f7be007` | postgres, INVOKER, IMMUTABLE, pg_catalog. ACL hiện có gồm PUBLIC, postgres, anon, authenticated, service_role, aka_agent_desktop |
| `private.aka_agent_staff_scope_for_request()` | `d417807fa9dc08cfecbd6cd0aab7df3e` | postgres, DEFINER, STABLE, pg_catalog. postgres, aka_agent_desktop, service_role, aka_agent_chat_api |
| `public.aka_agent_app_access_separate(bigint)` | `38a487450a871d167f9df67f9a9c393e` | postgres, DEFINER, STABLE, pg_catalog, public, private. postgres, aka_agent_desktop, service_role, aka_agent_chat_api |

[Fixture phụ thuộc](../scripts/old-phone-customers/dependencies.sql) chỉ dùng trong cụm kiểm thử rỗng. [Bản gỡ](../scripts/old-phone-customers/rollback.sql) kiểm lại cả ba định nghĩa và quyền trước khi gỡ, cũng chạy trong một giao dịch. Không thay đổi bảng hoặc bộ chạy.

## Cách đọc và giữ kết quả

- Khoảng ngày tạo chiến dịch theo giờ Việt Nam, bao gồm hai đầu. Mặc định 30 ngày, tối đa 90. Không chọn chiến dịch cụ thể sẽ lấy toàn bộ chiến dịch phù hợp, kể cả chiến dịch đã xoá. Danh mục 50 dòng mỗi trang, số data đếm theo input của từng chiến dịch.
- Khoá phân trang theo ngày tạo và ID chiến dịch, rồi thời điểm và ID chi tiết. Dùng cùng mốc thời gian DB cho cả phiên đọc. Truy vấn chi tiết bắt đầu bằng campaign_id và trạng thái, đi qua `idx_auto_campaign_details_automation_status`. Kiểm người gửi trong phạm vi này. Chỉ lấy `zalo_message_friend` và `zalo_message_stranger` thành công, tối đa 5.000 lượt mỗi lần.
- Tiến độ dùng `done` cho chiến dịch đã đọc xong. Tóm tắt dùng `customerCampaigns` cho chiến dịch đã đọc được ít nhất một SĐT hợp lệ. Con trỏ giữ tổng này và cờ `counted` của chiến dịch ở biên lượt đọc. Không đếm lặp khi đọc tiếp, không tính dòng xem trước hoặc chiến dịch rỗng.
- Lấy số từ target, dữ liệu đầu vào, hoặc liên hệ cùng tài khoản và nhân viên. UID chỉ là điều kiện nối liên hệ nội bộ khi tra bổ sung số, tên, tag. RPC và danh sách thêm vào form đều không trả UID. Chuẩn hoá SĐT Việt Nam và gộp theo số. Với dòng thiếu số hợp lệ, đếm lượt do không có khoá SĐT để đếm khách.
- `packages/control-api/src/oldPhoneCustomers.ts` của WebApp là bản gốc. [Bản Desktop](../src/shared/oldPhoneCustomers.ts) có cùng MD5 `093458fb796576ff7f2f6dc989c4baf6`. Electron main giữ tối đa 64 MiB cho phiên Desktop. API dành tối đa 16 MiB mỗi phiên đăng nhập và 64 MiB mỗi tiến trình cho cache. Các form cùng phiên chia sẻ hạn mức. Đóng form hoặc đổi phạm vi sẽ giải phóng lượt cũ. Kết quả còn lại hết hạn sau 10 phút từ lượt đọc gần nhất. Huỷ phiên Desktop sẽ xoá cache. API nhiều tiến trình cần đưa các yêu cầu của cùng phiên đọc về cùng tiến trình.
- Khi chạm trần, giữ các số đã gộp và phần vừa bộ nhớ của lượt cuối, hiện câu 104, ẩn “Đọc tiếp”. Phiên khác không bị thu hồi. Nếu chưa đủ chỗ cho phiên mới, API trả ngay `waiting: true` trước khi gọi DB. Form hỏi lại sau mỗi 2 giây chờ. Dừng trong lúc chờ huỷ ngay và hiện “Đọc lại”. Đóng form huỷ hẹn giờ và giải phóng lượt.
- Hạn mức là ước tính dung lượng cache theo chuỗi JSON và chi phí lưu khoá. Không bao gồm bộ nhớ tạm khi xử lý một lượt, HTTP hoặc toàn bộ tiến trình. Với dữ liệu mẫu ngắn, vừa và dài, Web/iOS giữ lần lượt 35.287, 29.887 và 19.044 SĐT. Desktop giữ 140.854, 119.376 và 76.109 SĐT. Mỗi lượt RPC vẫn tối đa 5.000 lượt gửi, mỗi lần thêm tối đa 20.000 số.
- Tìm kiếm, tag, tài khoản gửi, chọn tất cả và trang 100 số cùng dùng kết quả đã đọc. Chip chống gửi lặp căn cứ lần gửi gần nhất trong phạm vi đã đọc và mốc giờ DB. Dừng cho hoàn tất lượt đang chạy. Dùng kết quả một phần có thể thiếu lần nhận ở các chiến dịch chưa đọc. Kiểm soát gửi thật vẫn thuộc bộ chạy.
- Chỉ chuyển tên và số vào form. Giữ cách chia đều và dùng chung, kiểm trùng với các dòng đã có. Cột Nguồn chỉ đánh dấu các dòng vừa thêm trong bộ nhớ form Desktop. Chiến dịch đã lưu dùng lại bước thêm người nhận để người dùng xác nhận lịch và trạng thái. Các giới hạn số dòng riêng của chiến dịch vẫn có hiệu lực khi lưu.
- Mỗi lần chọn tối đa 20.000 số. Dữ liệu từ các nguồn trộn chung trong form, nên các đường tạo và thêm của `zalo_message_phone` dùng lô 1.000 kể cả khi kèm dòng nhập tay hoặc tải lên. Các hành động khác giữ kích thước lô cũ.

## Kiểm chứng

Đo production với giao dịch READ ONLY và ROLLBACK, dùng EXPLAIN ANALYZE, BUFFERS và TIMING OFF. Chọn nhân viên có nhiều chiến dịch Zalo nhắn tin nhất, khoảng 90 ngày. [Truy vấn đối chiếu](../scripts/old-phone-customers/measure.sql) lấy 5.000 lượt từ 83 chiến dịch trong 1.468 chiến dịch phù hợp, dùng chỉ mục theo campaign_id, 14.347 block đọc, 51.147 hit, 22.627,228 ms dưới trần 60 giây. Không xả cache production. Đây là phần đọc và tra thông tin, chưa tính chi phí vòng lặp PL/pgSQL, gộp JSON đầy đủ, RLS của Desktop và HTTP. Chưa thể kết luận thời gian toàn RPC khi bộ nhớ đệm hoàn toàn nguội.

| Bài kiểm | Kết quả cục bộ |
| --- | --- |
| `sh scripts/old-phone-customers/test.sh` | PG 17 đạt. Khoảng ngày, quyền, loại, trạng thái, chiến dịch xoá, gộp số, lọc hành động, 10.003 lượt qua 1.003 chiến dịch, trùng thời gian, biên đúng 5.000, SĐT hợp lệ đầu tiên ở dòng 5.001, bộ đếm tóm tắt và tiến độ độc lập, quyền và bản gỡ. Kết thúc ROLLBACK |
| `node scripts/old-phone-customers/parity.cjs` | MD5 hai file khớp |
| `npx tsc --noEmit -p tsconfig.node.json` và `npx tsc --noEmit -p tsconfig.web.json` | Cả hai đạt |
| `OLD_PHONE_SMOKE=1 node scripts/run-campaign-data-validation-ui-smoke.cjs` | Electron dùng IPC giả. Mở khi chưa chọn tài khoản, đổi nguồn, lọc, định dạng ngày, tự dừng khi hết bộ nhớ và dùng phần đã đọc, dừng thủ công, tiếp tục, xác nhận, thêm 20.000 số, chia 6.667, 6.667, 6.666 và kiểm UID trống. Kiểm dừng lúc chờ, tiến độ, khoảng cách trong hộp xác nhận, ô chọn và độ rộng SĐT, Nguồn trên 100 dòng sau khi thêm |
| `AKA_SMOKE_SKIP_SCREENSHOT=1 node scripts/run-campaign-data-validation-ui-smoke.cjs` | 26 ca cũ đạt. Sửa kỳ vọng của test theo nhãn “link nhóm Facebook” có sẵn trong dev_3 |
