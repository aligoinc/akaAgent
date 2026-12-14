# V786: hàm đọc cho form "Lấy data từ chiến dịch cũ"

Ngày 14/12/2026. Phương án: [CAMPAIGN_HISTORY_DATA_PICKER_PLAN.md](CAMPAIGN_HISTORY_DATA_PICKER_PLAN.md). **Chưa apply.**
Tạo hàm làm PostgREST nạp lại schema nên apply ngoài giờ làm việc, trước khi deploy API/Web và build Desktop.

## Đợt 0: cách xếp kết quả (đo DB thật 14/12, chỉ đọc)

- Ghi chú của data không mang mã lỗi như phương án đoán: 120 chiến dịch Zalo mới nhất (20 ngày), data "hoàn thành": 5.481 ghi
  chú trống và không có dòng lịch sử nào, 467 ghi chú trống có lịch sử, 245 ghi chú có câu, chỉ 1 ghi chú kết bằng mã. ⇒ xếp
  kết quả **theo lịch sử** (`auto_campaign_details` theo `input_data_id`, có chỉ mục), không theo ghi chú.
- Data "hoàn thành" không có dòng lịch sử nào là nhóm "Đóng khi chưa chạy" (phần lớn chiến dịch nhập từ akaBiz).
- Thời gian: nhân viên nhiều chiến dịch Zalo nhất (2362, 200 chiến dịch, 13.063 data) xếp kết quả cả bộ mất 9,6–9,9 giây
  (thành công 4.179, chưa chạy 3.365, không có Zalo 3.260, thất bại 1.273, giữ lại 986). Trần hàm 60 giây.

## Luật xếp (trong `private.campaign_history_rows_v1`)

| Nhóm | Điều kiện |
| --- | --- |
| Chưa chạy | data "chờ xử lý" / "đang chạy" |
| Đang giữ lại | data "tạm dừng" |
| Thành công | có lượt nhắn tin / kết bạn / nhắn group `report_group = success` |
| Đóng khi chưa chạy | không có dòng lịch sử của các bước chính |
| Không rõ kết quả | mã cuối thuộc lớp `unknown_delivery` hoặc trạng thái "chưa rõ kết quả" |
| Không có Zalo | bước cuối là Tìm SĐT "không tồn tại" |
| Thất bại | còn lại |

Bước chính: `zalo_find_phone_user`, `zalo_message_stranger`, `zalo_message_friend`, `zalo_add_friend`, `zalo_message_group`
(gắn tag, đổi tên không tính). Mã công khai và câu lấy từ `auto_error` theo `error_code` của dòng cuối. UID / SĐT / tên thiếu
trong data thì lấy từ `data.target` của lịch sử. Tương tác theo lượt gửi cuối (`auto_campaign_detail_zalo_engagement`).

## Hàm

`public.aka_agent_campaign_history_v1(p_staff_id, p_organization_id, p_request jsonb)`: vỏ SQL `SECURITY INVOKER`, EXECUTE cho
`aka_agent_desktop` và `service_role`. Gọi `private.campaign_history_read_v1` (`SECURITY DEFINER`, 60 giây): kiểm vai trò
(`current_setting('role')`), phiên Desktop phải đúng nhân viên (`aka_agent_staff_scope_for_request`), nhân viên thuộc tổ chức.
DEFINER vì Desktop không có quyền đọc bảng tương tác và để khỏi chạy RLS từng dòng.

Chế độ: `catalog` (200 chiến dịch mới nhất theo bộ lọc + tài khoản), `summary` (số theo nhóm kết quả, mã lý do theo ô Kết quả
đang chọn), `page` (con trỏ `campaignId:dataId`, đi từng chiến dịch, dừng khi đủ trang), `ids` (tối đa 10.000), `groupBy:
customer` (đúng một tài khoản, gộp theo UID, lọc số ngày từ lần gửi cuối / số lần gửi / đang là bạn bè). Hợp đồng:
`src/shared/campaignHistoryData.ts` (chép nguyên văn WebApp `packages/control-api`).

## Kiểm

Sau kiểm thử lặp 15/12 (mục 10.1 của phương án): thêm hàm `private.campaign_history_text_v1` (bỏ khoảng trắng Unicode, inline được); `is_fr` so `= 1`; 200 chiến dịch mới nhất theo ngày tạo, đi theo id; yêu cầu sai chỉ ra `campaign_history_*` SQLSTATE 22023 (thêm `_cursor`, `_request`); preflight kiểm kiểu 47 cột.

`sh scripts/campaign-history-data/test.sh` (PG16/17 rỗng, 114 ca; trước đây 30 ca: phạm vi, xếp kết quả, mã, con trỏ, theo khách, quyền Desktop
/ anon, chặn chạy lại, gỡ). Gỡ: `migrations/rollback_v786_campaign_history_data.sql`.
