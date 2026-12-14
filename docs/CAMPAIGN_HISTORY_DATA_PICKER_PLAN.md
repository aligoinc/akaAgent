# Phương án: lấy lại data từ chiến dịch cũ để chạy lại

Ngày 14/12/2026. **Đã code ngày 14/12/2026 theo yêu cầu ("Làm xong hết đi"), chưa apply DB, chưa deploy / build; tình trạng ở [mục 10](#10-tình-trạng-code-15122026).** Đã chốt đủ 7 câu cùng ngày (người dùng: "1. Đồng ý… 2. Đối với
cùng một tài khoản thì hãy sử dụng UID… 3. Đối với chiến dịch bạn bè chỉ nhắm vào chiến dịch cũ là bạn bè thôi. 4–7 theo phương
án của bạn… Chưa code"); quyết định ở [mục 9](#9-quyết-định-đã-chốt-14122026). Sau khi xem bản thiết kế, người dùng đổi câu 1
("Tạo ra form mới đi. Form này chuyên chỉ lọc data cũ từ chiến dịch - chuyên biệt"): làm **form riêng**, không thêm nguồn vào
form "Quét data" / "Lấy danh bạ Zalo". Cùng ngày người dùng thêm: chiến dịch khách hàng cũ dùng form này thay cho cửa sổ chọn
khách hiện tại ([mục 7](#7-chiến-dịch-nhắn-tin-kết-bạn-đến-khách-hàng-cũ)).

Bản thiết kế màn hình (5 màn: chọn data cho chiến dịch SĐT, xác nhận trước khi thêm, đường vào, chiến dịch bạn bè, chiến dịch
khách hàng cũ):
https://claude.ai/artifact/J2YbxM24hu9dK55N1fPra1 (chưa duyệt; dữ liệu trong bản vẽ là dữ liệu mẫu).

Số đo lấy từ DB thật akachat (`cgjbsmqtfhqvttudyjzq`) ngày 14/12/2026 bằng truy vấn chỉ đọc, chỉ đếm, không đọc tên hay SĐT
của khách. Code đối chiếu: akaAgent `dev_3` @ `871b666`, akaAgentWebApp `dev_1` @ `c5a21e2`.

## 1. Yêu cầu

1. Đánh giá form "Lấy danh bạ Zalo", nguồn **"Zalo - Load khách hàng cũ từng gửi tin"**, theo mục đích: người dùng lặp lại data
   của các chiến dịch cũ thật chi tiết, lọc được theo **tài khoản**, **hành động**, **chiến dịch**, và theo **trạng thái chạy của
   từng data**, để lấy data cũ chạy lại.
2. Thêm lựa chọn mở form này trong chiến dịch **Zalo - Nhắn tin, kết bạn đến SĐT** (`zalo_message_phone`). Theo ghi chú việc:
   - không giới hạn tài khoản (lấy được data của mọi tài khoản);
   - tự đặt bộ lọc SĐT; chọn là chọn SĐT;
   - data cùng tài khoản với chiến dịch thì lấy UID + SĐT, khác tài khoản thì chỉ lấy SĐT.
3. Thêm cho chiến dịch **Zalo - Gửi tin nhắn đến bạn bè** (`zalo_message_friend`): tự điền tài khoản và hành động rồi khoá lại,
   khách chỉ chọn data trong đúng loại hành động này.

## 2. Form hiện tại làm được gì

Form có ở cả Desktop (`src/renderer/src/components/DataScan/DataScanModal.tsx`) và Web
(`akaAgentWebApp/apps/web/src/features/DataPage.tsx`). Hai bản giống nhau về bộ lọc.

| Phần | Hiện có |
| --- | --- |
| Tài khoản | Chọn **một** tài khoản Zalo, bắt buộc. Web chỉ cho tài khoản Zalo Server (`aka-agent-control.columnFilters.ts:88`, `requireCapability('zaloServer')`); Desktop cho mọi loại. |
| Hành động | "Chọn hành động gửi tin nhắn": tick nhiều trong 3 loại chiến dịch Nhắn tin theo SĐT, Nhắn tin bạn bè, Nhắn tin thành viên nhóm (`DataScanModal.tsx:78`). Hàm DB nhận thêm 2 loại app không gửi. |
| Thời gian | Từ ngày / Đến ngày theo giờ ghi lượt gửi, mặc định 7 ngày gần nhất. |
| Tag | Tag Zalo, Tag akaBiz (có "Chưa gắn tag"). |
| Lọc cột | Tên, Tên gốc Zalo, SĐT, UID, Tag, Tên group, Hành động gần nhất, Số tin đã gửi, Ngày gửi gần nhất, Số ngày từ lần gửi gần nhất, Trạng thái gửi tin gần nhất (chữ tự do), Ghi chú gửi tin gần nhất, "Trạng thái của người nhận trong tin nhắn gần nhất". |
| Đọc ở đâu | `aka_agent_read_filtered_remarketing_v1` (thân V600). Web khi không lọc cột thì đọc thẳng bảng (`aka-agent-control.remarketing.ts`). |

Cách hàm đọc (V600, dòng 37–141):

- Chỉ đọc **lượt nhắn tin** trong `auto_campaign_details` (`action_code` là `zalo_message_stranger` hoặc `zalo_message_friend`).
- **Gom mỗi khách một dòng theo UID**, trong một tài khoản; dòng hiện kết quả của lượt gửi gần nhất và số lần đã gửi.
- Chiến dịch gần nhất có trong dữ liệu trả về (`latestCampaignId`, `latestCampaignName`) nhưng không hiện, không lọc được.
- "Trạng thái của người nhận trong tin nhắn gần nhất" thật ra là **hiện có phải bạn bè không** (`zalo_users.is_fr`), không liên
  quan tin nhắn (V600 dòng 98). Nhãn đang sai nghĩa.

Đường vào hiện nay: chỉ chiến dịch **Nhắn tin, kết bạn đến khách hàng cũ** (`zalo_message_remarketing_customer`) mở nguồn này
(nút "Chọn khách hàng cũ Zalo", khoá hành động và tài khoản; đó là màn hình trong ảnh chụp). Trên Web loại này còn có nút "Agent
chọn khách hàng" (AI dựng bộ lọc, hàm riêng `aka_agent_read_zalo_sent_customer_filter_v1`, WebApp
`docs/CAMPAIGN_SENT_CUSTOMER_AGENT.md`). Chiến dịch Nhắn tin theo SĐT không có
đường vào; chiến dịch Nhắn tin bạn bè chỉ có "Chọn bạn bè Zalo" (nguồn `zalo_friends`, khoá tài khoản và hành động).

## 3. Đánh giá theo từng tiêu chí

**Kết luận: chưa đạt.** Form được làm cho việc "gửi lại cho người tài khoản này từng nhắn", không phải "lấy lại data của chiến
dịch cũ". Thiếu nặng nhất là lọc theo chiến dịch và trạng thái chạy của từng data.

| Tiêu chí | Đạt? | Chi tiết |
| --- | --- | --- |
| Theo tài khoản | Một phần | Chỉ một tài khoản mỗi lần. 846/1.253 nhân viên chạy chiến dịch nhắn tin Zalo trong 60 ngày dùng từ 2 tài khoản (p90 5, nhiều nhất 58). Trên Web, chỉ tài khoản Zalo Server dùng được, trong khi 41% chiến dịch Nhắn tin theo SĐT 60 ngày chạy bằng Zalo QR hoặc Zalo trình duyệt (5.268/12.782). |
| Theo hành động | Một phần | Có 3 loại chiến dịch. Nhưng chỉ tính bước **nhắn tin**: chiến dịch chỉ kết bạn (73 chiến dịch SĐT / 60 ngày) không có trong danh sách, kết quả kết bạn của 4.499 chiến dịch vừa nhắn vừa kết bạn không lọc được, kết quả bước Tìm SĐT không có. |
| Theo chiến dịch | Không | Không có bộ lọc chiến dịch. Mỗi nhân viên có trung vị 5, p90 22, nhiều nhất 510 chiến dịch nhắn tin Zalo trong 60 ngày. Vì gom theo người, một khách có ở 3 chiến dịch chỉ hiện chiến dịch cuối. |
| Trạng thái chạy từng data | Không | Chỉ thấy data **đã có lượt nhắn tin** (thành công hay thất bại, dạng chữ tự do). Không thấy: data chưa chạy, data bị giữ (loại trừ, chống gửi lặp, nằm trong Nhóm data loại trừ), data hỏng ở bước Tìm SĐT (số không có Zalo), data đóng mà chưa chạy, data nhập từ akaBiz. Không có mã lỗi để lọc (Z122, Z216…), không lọc được tương tác (đã xem, đã phản hồi, đồng ý kết bạn). |
| Đúng đơn vị để chạy lại | Không | Dòng là UID của một tài khoản. UID khác nhau theo tài khoản gửi, nên không dùng được cho chiến dịch chạy bằng tài khoản khác; data không có UID (Tìm SĐT hỏng) bị bỏ. Lọc trùng của form so theo UID, không theo SĐT. |

Số đo cho thấy phần đang thiếu là phần lớn:

- 300 chiến dịch Nhắn tin theo SĐT mới nhất (một phần còn đang chạy): 86.510 data "chờ xử lý", 18.286 xong không ghi chú,
  6.790 "Không tồn tại (Z216)", 4.257 "Người nhận chặn tin nhắn từ người lạ (Z122)", khoảng 250 data bị giữ vì loại trừ, chống
  gửi lặp hoặc Nhóm data. Form chỉ thấy được nhóm thành công và Z122.
- Khoảng một ngày lịch sử gần nhất: Tìm SĐT "không tồn tại" 32.890 lượt; nhắn người lạ thất bại 27.368 / 99.580 lượt.
- Chiến dịch nhập từ akaBiz có data "hoàn thành" mà không có dòng lịch sử nào trong akaAgent (ví dụ 4 chiến dịch nhập sáng 14/12,
  3.000 data): form không bao giờ thấy những data này.

## 4. Đề xuất: form riêng "Lấy data từ chiến dịch cũ"

Một form (cửa sổ) riêng, chỉ để lấy lại data của chiến dịch cũ; mỗi dòng là **một data của một chiến dịch**
(`auto_campaign_input_data`), kèm kết quả chạy. Không gắn vào form "Quét data" của Desktop (`DataScanModal.tsx`) hay "Lấy danh bạ
Zalo" của Web (`DataPage.tsx`): hai form đó và mọi nguồn trong đó giữ nguyên cho Nhóm data và trang dữ liệu, gồm "Load khách hàng
cũ từng gửi tin"; chỉ sửa nhãn cột "Trạng thái của người nhận…" thành "Đang là bạn bè". Chiến dịch khách hàng cũ thôi mở form cũ,
chuyển sang form mới (mục 7). "Agent chọn khách hàng" trên Web giữ nguyên. Form mới viết thành component riêng trên Desktop và Web, không dùng lại `DataScanModal` (bảng, phân trang, chọn,
xuất Excel làm riêng theo bộ lọc của form này).

Bố cục (theo bản thiết kế): đầu form ghi chiến dịch đang thêm vào; hàng bộ lọc chung (Tài khoản, Loại chiến dịch, Từ ngày, Đến ngày,
Tìm kiếm); cột trái là Chiến dịch, Kết quả, Lý do, Tương tác; bên phải là bảng; chân form là số đã chọn, "Chọn cả N data theo bộ
lọc", nút Tiếp tục sang bước xác nhận (4.4). Trên điện thoại cột trái xếp lên trên bảng.

### 4.1 Bộ lọc

| Bộ lọc | Cách chọn | Ghi chú |
| --- | --- | --- |
| Tài khoản | Nhiều, mặc định tất cả tài khoản Zalo của nhân viên (cả QR, trình duyệt, Server; tài khoản đã xoá ghi "(đã xoá)") | Đọc lịch sử chỉ cần DB nên Web cũng mở cho tài khoản không phải Server. |
| Loại chiến dịch | Nhiều: Nhắn tin theo SĐT, Nhắn tin bạn bè, Nhắn tin thành viên nhóm, khách hàng cũ, đề xuất Zalo, group thời gian thực | |
| Thời gian | Từ ngày / Đến ngày, mặc định 30 ngày; tính theo ngày tạo chiến dịch | Thời gian giới hạn danh sách chiến dịch, không phải từng lượt gửi. |
| Chiến dịch | Chọn nhiều, có ô tìm; mỗi dòng: tên · tài khoản · ngày tạo · số data | Danh sách lọc theo ba bộ lọc trên. |
| Kết quả | Ô chọn có số đếm: Chưa chạy · Đang giữ lại · Thành công · Không có Zalo · Thất bại · Không rõ kết quả · Đóng khi chưa chạy | Cách xếp ở 4.3. |
| Lý do | Chọn nhiều theo mã công khai có trong kết quả đang lọc, ví dụ "Z122 Người nhận chặn tin nhắn từ người lạ (4.257)" | Câu lấy từ `auto_error.customer_title`. |
| Tương tác | Đã xem · Đã phản hồi · Đồng ý kết bạn · Từ chối kết bạn · Chưa có | Từ `auto_campaign_detail_zalo_engagement`; lượt gửi trong 06/10–12/11/2026 không có dữ liệu (theo dõi tương tác tắt). |
| Có SĐT / có UID | Ô chọn | Khoá theo chế độ mở (4.4). |
| Tìm kiếm, Tag Zalo, Tag akaBiz | Như hiện nay | Tag Zalo gắn theo tài khoản nên chỉ bật khi chọn đúng một tài khoản. |

Cột bảng: Tên · SĐT · UID · Tài khoản · Chiến dịch · Loại · Trạng thái data · Kết quả (kèm mã) · Lần chạy cuối · Tương tác.
Xuất Excel đủ các cột này.

### 4.2 Hàm đọc trong DB

Một hàm chỉ đọc mới, ví dụ `aka_agent_read_campaign_history_data_v1(p_staff_id, p_organization_id, p_auth_username,
p_auth_password, p_query)`, `SECURITY DEFINER`, quyền cho `aka_agent_desktop` và `service_role`, trần 60 giây, ba chế độ:

- `catalog`: danh sách chiến dịch theo tài khoản, loại, thời gian, kèm số data theo từng nhóm kết quả (cho bộ lọc Chiến dịch và
  số đếm của ô Kết quả);
- `page`: một trang data (100–500 dòng, con trỏ `(campaign_id, id)`);
- `ids`: lấy hết data đã chọn để đưa vào chiến dịch (trần 10.000 dòng mỗi lần, như nhập file).

`page` và `ids` nhận thêm `groupBy: 'customer'` cho chế độ xem theo khách của chiến dịch khách hàng cũ (mục 7): chỉ khi lọc đúng
một tài khoản, gộp theo UID, sắp theo lần gửi cuối mới nhất trước; số đếm của ô Kết quả vẫn theo data.

Đọc theo `campaign_id` (đã có chỉ mục), chỉ trong chiến dịch của chính nhân viên, chưa xoá. Số đo để chọn trần: mỗi chiến dịch
SĐT có trung vị 210 data, p90 794, nhiều nhất 9.065; nhân viên nhiều nhất 510 chiến dịch trong 60 ngày. Phải chọn tối đa khoảng
200 chiến dịch mỗi lần đọc, và đo thời gian trên nhân viên lớn nhất trước khi chốt.

Hợp đồng bộ lọc và kết quả viết ở WebApp `packages/control-api` rồi chép nguyên văn sang akaAgent `src/shared` (như các hợp đồng
dùng chung khác).

### 4.3 Xếp kết quả từng data

Tính trong DB, không đọc chữ trên giao diện:

| Nhóm | Khi nào |
| --- | --- |
| Chưa chạy | Data "chờ xử lý" hoặc "đang chạy". |
| Đang giữ lại | Data "tạm dừng" (loại trừ gửi, chống gửi lặp, có trong Nhóm data loại trừ, mã 161…). |
| Thành công | Lượt nhắn tin hoặc kết bạn cuối cùng thành công. |
| Không có Zalo | Bước Tìm SĐT trả "không tồn tại" (Z216, Z219). |
| Thất bại | Có lượt hỏng với mã lỗi khác (Z122, Z114…). |
| Không rõ kết quả | Mã nhóm không rõ đã gửi (UNK01, SYS02…): khách có thể đã nhận. |
| Đóng khi chưa chạy | Data "hoàn thành" mà không có dòng lịch sử nào (hết ngày kết thúc, dừng đột ngột, nhập từ akaBiz). |

Hai cách lấy mã lỗi, phải chọn ở đợt 0 (mục 8):

- **Theo lịch sử**: lượt cuối của từng bước trong `auto_campaign_details` theo `input_data_id` (có chỉ mục), mã lấy từ
  `error_code` → `auto_error.public_code`. Đúng nhất, nhưng lọc theo kết quả trên vài chục nghìn data thì phải tra lịch sử cho
  từng data (đọc nguội khoảng 0,75 ms mỗi dòng), dễ chạm trần 60 giây.
- **Theo ghi chú của data**: engine v2 ghi câu kèm mã ở cuối ghi chú, ví dụ "Không tồn tại (Z216)"; theo mẫu đọc 14/12, data thành
  công thì ghi chú trống. Rẻ hơn nhiều, nhưng ghi chú có thể bị ghi đè, và chưa biết bộ chạy cũ ghi thế nào.

Đề xuất: lọc nhanh theo trạng thái + ghi chú, rồi tra lịch sử cho trang đang xem để hiện mã chính xác; nếu đợt 0 cho thấy hai cách
lệch nhiều thì mới thêm cột kết quả có cấu trúc vào data (thêm cột vào bảng lớn, đổi hàm báo kết quả của engine: việc lớn hơn).

### 4.4 Đưa data đã chọn vào chiến dịch

Bấm Tiếp tục thì sang bước xác nhận trong cùng form: số đã chọn, số dòng bỏ vì thiếu thông tin cần, số gộp trùng, số sẽ thêm; với
chiến dịch SĐT tách thêm "Tên + SĐT + UID" (cùng tài khoản) và "Tên + SĐT" (tài khoản khác); có data "Không rõ kết quả" thì cảnh
báo kèm nút bỏ các data đó. Bấm Thêm mới ghi vào chiến dịch.

## 5. Chiến dịch Nhắn tin theo SĐT

Đường vào:

- Desktop: thêm mục "Từ chiến dịch cũ" vào menu "Nguồn khác ▾" (`CampaignFormModal.tsx:17988`, hiện chỉ có "Từ những người
  inbox fanpage") và vào "Thêm data" của chiến dịch đã tạo (`AddDataToCurrentCampaignModal.tsx`); mục này mở form riêng ở mục 4.
  Form Agent làm giống.
- Web: thêm nút "Lấy từ chiến dịch cũ" cạnh "Thêm người nhận" / "Thêm bằng nhóm" (`CampaignFormPage.tsx`, hiện loại này không có
  nút chọn data nào) và vào `CampaignAddDataModal.tsx`.

Khi mở:

- Tài khoản: tất cả tài khoản Zalo của nhân viên, không khoá, không giới hạn.
- "Có SĐT" bật sẵn và khoá; dòng không có SĐT (data của chiến dịch nhắn bạn bè, thành viên nhóm theo UID) không chọn được.
- Lọc trùng theo SĐT đã chuẩn hoá (`normalize_phone`), không theo UID.
- Chọn là chọn SĐT. Mỗi dòng đã chọn nhớ tài khoản gốc (tài khoản đã chạy data đó) trong form, chưa ghi DB.
- **Cùng tài khoản thì dùng UID, khác tài khoản thì dùng SĐT** (chốt 14/12, câu 2): UID của cùng một người khác nhau theo tài
  khoản gửi.
  - Chiến dịch một tài khoản: dòng có tài khoản gốc trùng tài khoản của chiến dịch thì thêm tên + SĐT + UID; dòng của tài khoản
    khác chỉ thêm tên + SĐT.
  - Chiến dịch nhiều tài khoản (mặc định chia đều data cho các tài khoản): chia đều như hiện nay trước, rồi dòng nào được chia về
    đúng tài khoản gốc của nó thì giữ UID, còn lại bỏ UID. Không đổi cách chia để giữ UID, vì chia đều là mặc định đã chốt
    11/11/2026. (Chi tiết này chọn theo đề xuất; muốn ưu tiên giao data về đúng tài khoản cũ để dùng UID nhiều hơn thì đổi
    được, đổi lại các tài khoản nhận số data không đều.)
  - Đổi tài khoản của chiến dịch sau khi đã chọn data: form tính lại UID theo quy tắc trên lúc lưu.

### 5.1 Chạy bằng UID khi cùng tài khoản

**Hiện nay UID trong data của chiến dịch SĐT không được dùng.** Bước Tìm SĐT của engine luôn tra lại số
(`packages/campaign-engine/src/zalo/messagePhone.ts:399`), không đọc UID có sẵn. Muốn quyết định 2 có tác dụng thì phải sửa engine
(đợt 2, mục 8). Đề xuất:

- Data của chiến dịch SĐT có UID, UID không phải dạng SĐT, và **UID có trong danh bạ của chính tài khoản đang gửi**
  (`zalo_users (account_id, zalo_uid)`, như cách V679 kiểm UID đúng tài khoản) thì bỏ bước Tìm SĐT, đi bước "xác định người nhận
  theo UID" mà chiến dịch nhắn thành viên nhóm đang dùng (đọc hồ sơ Zalo để lấy global ID cho từ chối nhận tin, loại trừ gửi, link
  từ chối). Không thoả một điều kiện nào thì tra số như cũ.
- Kiểm ở lúc chạy, không tin dữ liệu trong data: data có UID của tài khoản cũ (chiến dịch bị đổi tài khoản, file tải lên có cột UID
  sai) thì tự về tra số, không gửi nhầm UID.
- Đọc danh bạ lỗi hoặc quá hạn thì tra số như cũ (không chặn data).
- Lợi ích: không tốn lượt Tìm SĐT và không đụng giới hạn tra số của Zalo (mã 221, khoảng 40 lượt / 60 phút mỗi tài khoản). Đọc hồ
  sơ cũng có giới hạn riêng của Zalo (mã 221 lúc đọc hồ sơ), đã được xử lý từ V770 (tạm nghỉ rồi tự chạy tiếp).
- Hệ quả cần biết: lịch sử của data chạy bằng UID không có dòng "Tìm SĐT". Data đã tra số thành công rồi bị trả về hàng đợi (bước
  Tìm SĐT ghi UID ngược vào data, `desktopZaloPort.ts:203`) cũng sẽ đi đường UID ở lần chạy lại, tức bớt một lượt tra số.
- Bật bằng công tắc `auto_system_settings` mới (ví dụ `campaign.phone_reuse_uid`: off / orgs / all) để tắt được mà không cần phát
  hành app. Bản app cũ không biết công tắc nên vẫn tra số như hiện nay (an toàn, chỉ không tiết kiệm được).
- Sửa ở lõi engine nên có hiệu lực ở cả Desktop, App Server (VPS) và Fly: cần build Desktop, App Server, chép lõi sang ChatApi và
  deploy `worker`; cổng mới "UID có trong danh bạ của tài khoản" cài cho cả Desktop và Fly (Fly: ChatApi nhánh
  `claude/sleepy-carson-14wsgo`, mục 10.2). Bộ chạy cũ không đổi (vẫn tra số).

Các lớp bảo vệ khi chạy lại vẫn giữ nguyên: chống gửi lặp N ngày của chiến dịch mới, loại trừ gửi, từ chối nhận tin, kiểm người
nhận trên toàn hệ thống (V571 bỏ qua số đã biết không có Zalo). Hộp "Đã có ở chiến dịch khác" (V491) không chạy cho data lấy từ
nguồn này, vì người dùng chủ động lấy lại.

## 6. Chiến dịch Nhắn tin bạn bè

Đường vào: chỉ ở chế độ "Chọn bạn bè để gửi" (hai chế độ "Gửi cho tất cả bạn bè" và "theo tag" tự lấy danh sách lúc chạy). Thêm
nút "Từ chiến dịch cũ" cạnh nút "Chọn bạn bè Zalo" (Desktop và Web) và vào "Thêm data"; nút mở cùng form riêng ở mục 4. Cửa sổ
"Chọn bạn bè Zalo" giữ nguyên.

Khi mở:

- Tài khoản: tài khoản của chiến dịch, điền sẵn và khoá. Chiến dịch có nhiều tài khoản thì phải chọn một trước (như nút "Chọn
  khách hàng cũ Zalo" hiện nay).
- Loại chiến dịch: Nhắn tin bạn bè, điền sẵn và khoá; người dùng chỉ chọn trong chiến dịch nhắn bạn bè của tài khoản đó (chốt
  14/12, câu 3: không lấy data nhắn người lạ của cùng tài khoản). Gồm cả chiến dịch "Gửi cho tất cả bạn bè" / "theo tag", vì các
  chiến dịch này cũng tạo data cho từng người lúc bắt đầu lượt chạy.
- "Có UID" bật sẵn và khoá; lọc trùng theo UID; chọn là chọn UID (+ tên, SĐT nếu có).
- Kiểm UID đúng tài khoản lúc lưu (V679) vẫn chạy, nên UID của tài khoản khác không lọt vào được.

## 7. Chiến dịch Nhắn tin, kết bạn đến khách hàng cũ

Người dùng 14/12: "Sử dụng form này trong chiến dịch gửi tin nhắn đến khách hàng cũ - từng nhắn tin - thay cho form hiện tại."

Loại `zalo_message_remarketing_customer` gửi theo UID của chính tài khoản gửi (workflow 274: đọc hồ sơ theo UID, không tra số;
`packages/campaign-engine/src/zalo/messagePhone.ts:5`), nên mọi data phải có UID của đúng tài khoản. Ít khách dùng: 60 ngày tới
14/12 có 19 chiến dịch loại này của 13 nhân viên, 15 tài khoản (Nhắn tin theo SĐT: 12.997 chiến dịch); mỗi chiến dịch trung vị
641 data, p90 1.559, nhiều nhất 2.623.

Đường vào: nút **"Chọn khách hàng cũ Zalo"** giữ tên, nhưng mở form "Lấy data từ chiến dịch cũ" thay cho cửa sổ "Quét data"
(Desktop) / "Lấy danh bạ Zalo" (Web) nguồn "Load khách hàng cũ từng gửi tin". Chỗ đổi: Desktop `CampaignFormModal.tsx:18092`,
`CampaignAgentFormModal.tsx:17746`, `AddDataToCurrentCampaignModal.tsx:247`; Web `CampaignFormPage.tsx:338`,
`CampaignAddDataModal.tsx:92`. Như hiện nay, chiến dịch phải có đúng một tài khoản mới mở được.

Khi mở:

- Tài khoản: tài khoản của chiến dịch, điền sẵn và khoá.
- Loại chiến dịch: mặc định mọi loại có nhắn tin của tài khoản (Nhắn tin theo SĐT, bạn bè, thành viên nhóm, khách hàng cũ, đề
  xuất Zalo, group thời gian thực); bỏ bớt được, không khoá.
- Kết quả tick sẵn các nhóm đã từng gửi tin: Thành công, Thất bại, Không rõ kết quả (kèm cảnh báo). Chưa chạy, Đang giữ lại, Đóng
  khi chưa chạy chọn được nhưng không tick sẵn. Không có Zalo không chọn được (không có UID).
- "Có UID" bật sẵn và khoá. UID lấy từ data; data Nhắn tin theo SĐT chưa ghi UID thì lấy từ lượt Tìm SĐT thành công của chính data
  đó trong lịch sử (`auto_campaign_details.data->'target'->>'uid'` theo `input_data_id`). Số đo 14/12 trên 15 tài khoản đang
  dùng loại này, chiến dịch SĐT 120 ngày: 13.640 / 19.027 data "hoàn thành" không ghi chú có UID trong data, phần còn lại phải
  tra lịch sử.
- **Xem theo khách** (mặc định): mỗi dòng một khách, gộp theo UID trong các data đang lọc. Cột: Khách (kèm đang là bạn bè hay
  chưa), SĐT · UID, Gửi lần cuối (ngày, số ngày trước), Số lần gửi, Kết quả gần nhất (kèm mã), Chiến dịch gần nhất (kèm số chiến
  dịch khác), Tương tác. Nút "Theo data" chuyển sang bảng từng data như form chung; chọn ở đó thì lúc thêm vẫn gộp theo UID.
- Bộ lọc thêm: Gửi lần cuối cách đây ít nhất N ngày; Đã gửi tối đa N lần; Đang là bạn bè / Chưa là bạn bè (`zalo_users.is_fr`).
  Tag Zalo bật được vì chỉ có một tài khoản.
- Thêm vào chiến dịch: UID + tên + SĐT (nếu có); khách đã có trong chiến dịch được bỏ; kiểm UID đúng tài khoản lúc lưu (V679) vẫn
  chạy. Đã chọn khách "Không rõ kết quả" thì chân form ghi số đó. Trần 10.000 khách mỗi lần.

Bộ lọc cột của form cũ trong form mới:

| Form cũ | Form mới |
| --- | --- |
| Tên, Tên gốc Zalo, SĐT, UID | Tìm kiếm |
| Tag | Tag Zalo, Tag akaBiz |
| Hành động gần nhất | Loại chiến dịch |
| Số tin đã gửi | Cột Số lần gửi, lọc "Đã gửi tối đa N lần" |
| Ngày gửi gần nhất, Số ngày từ lần gửi gần nhất | Cột Gửi lần cuối, lọc "cách đây ít nhất N ngày" |
| Trạng thái / ghi chú gửi tin gần nhất | Kết quả, Lý do (theo mã) |
| Trạng thái của người nhận (thực ra là bạn bè) | Đang là bạn bè / Chưa là bạn bè |
| Tên group (group khách đang ở, đọc `zalo_group_members`) | Chưa có. Lọc được theo chiến dịch nhắn thành viên nhóm, không theo group khách đang ở. |

Khác form cũ:

- Form cũ đọc lượt nhắn tin trong khoảng ngày gửi; form mới đọc theo chiến dịch (khoảng ngày tạo chiến dịch), nên thấy thêm người
  chỉ được kết bạn, người chưa chạy, data đóng khi chưa chạy.
- Số lần gửi ở form cũ tính trên mọi chiến dịch của tài khoản trong khoảng ngày; form mới tính trên các chiến dịch đang chọn.
- Phạm vi như nhau: chiến dịch chưa xoá của chính nhân viên, đúng tài khoản (V600 dòng 72–74).

Đo thời gian đọc trên tài khoản nhiều data nhất trước khi chốt trần: 15 tài khoản đang dùng loại này có 53.620 data ở 4 loại chiến
dịch trong 120 ngày.

## 8. Chia đợt

| Đợt | Việc | Ghi chú |
| --- | --- | --- |
| 0 | Kiểm luật xếp kết quả (4.3) trên DB thật: so cách theo ghi chú với cách theo lịch sử, cho engine v2, bộ chạy cũ, data nhập từ akaBiz; đo thời gian đọc trên nhân viên có nhiều chiến dịch nhất. | Chỉ đọc, không đổi gì. Quyết định cách lấy mã lỗi. |
| 1 | Hàm DB đọc + danh mục (cả gộp theo khách); hợp đồng dùng chung; form riêng "Lấy data từ chiến dịch cũ" trên Desktop và Web (component mới, có bước xác nhận); đường vào ở chiến dịch SĐT và bạn bè (tạo, Agent, Thêm data), quy tắc giữ UID khi cùng tài khoản (mục 5); chiến dịch khách hàng cũ chuyển nút "Chọn khách hàng cũ Zalo" sang form mới, xem theo khách (mục 7); sửa nhãn "Đang là bạn bè". | Thứ tự đưa lên: apply SQL ngoài giờ làm việc (tạo hàm làm PostgREST nạp lại schema) → deploy API/Web → build Desktop. iOS để sau. |
| 2 | Engine chạy bằng UID khi cùng tài khoản (mục 5.1), sau công tắc `campaign.phone_reuse_uid`; thêm cột kết quả có cấu trúc nếu đợt 0 thấy ghi chú không tin được. | Bắt buộc để quyết định 2 có tác dụng; trước khi có đợt 2, UID được lưu nhưng engine vẫn tra số (không sai, chỉ chưa tiết kiệm). Đổi lõi engine: build Desktop, App Server, deploy `worker` Fly. |

## 9. Quyết định đã chốt (14/12/2026)

| # | Câu hỏi | Chốt |
| --- | --- | --- |
| 1 | Nguồn mới hay sửa nguồn cũ | Form riêng "Lấy data từ chiến dịch cũ" (mỗi dòng một data), chuyên cho việc này; không thêm nguồn vào form "Quét data" / "Lấy danh bạ Zalo" (người dùng đổi sau khi xem bản thiết kế: "Tạo ra form mới đi. Form này chuyên chỉ lọc data cũ từ chiến dịch - chuyên biệt"). Form cũ và nguồn "Load khách hàng cũ" (mỗi dòng một khách) giữ nguyên cho Nhóm data và trang dữ liệu. |
| 2 | Chiến dịch SĐT: UID hay SĐT | Cùng tài khoản thì dùng UID, khác tài khoản thì dùng SĐT, vì UID của cùng một người khác nhau theo tài khoản gửi. Cách áp ở form: mục 5; cách chạy: mục 5.1 (đợt 2). |
| 3 | Chiến dịch bạn bè lấy data từ đâu | Chỉ từ chiến dịch nhắn tin bạn bè cũ của cùng tài khoản. |
| 4 | Phạm vi tài khoản | Chỉ tài khoản của chính nhân viên, như mọi nguồn khác. |
| 5 | Ô Kết quả tick sẵn | Tất cả trừ "Không có Zalo"; nhóm "Không rõ kết quả" hiện cảnh báo khách có thể đã nhận. |
| 6 | Trần | Tối đa 200 chiến dịch mỗi lần đọc, 10.000 data mỗi lần thêm. |
| 7 | Web cho tài khoản Zalo QR / trình duyệt | Có (nguồn này chỉ đọc DB, không cần máy đang chạy). |
| 8 | Chiến dịch khách hàng cũ | Dùng form mới thay cho cửa sổ chọn khách hiện tại (người dùng 14/12: "Sử dụng form này trong chiến dịch gửi tin nhắn đến khách hàng cũ - từng nhắn tin - thay cho form hiện tại"). Cách làm: mục 7. |
| 9 | Khách hàng cũ: ô Kết quả tick sẵn | Thành công, Thất bại, Không rõ kết quả (các nhóm đã từng gửi tin). Người dùng 14/12: "Đồng ý cả 4 đề xuất, chốt luôn" (câu 9–12). |
| 10 | Khách hàng cũ: cách xem mặc định | Theo khách (mỗi dòng một UID), có nút chuyển sang xem theo data. |
| 11 | "Agent chọn khách hàng" trên Web | Giữ nguyên, không chuyển sang form mới. |
| 12 | Nguồn "Load khách hàng cũ từng gửi tin" | Giữ nguyên trong Nhóm data và trang "Lấy danh bạ Zalo"; chỉ chiến dịch khách hàng cũ thôi dùng. |

## 10. Tình trạng code (14/12/2026)

Người dùng 14/12: "Làm xong hết đi". Nhánh `claude/sleepy-carson-14wsgo` ở akaAgent và akaAgentWebApp; chưa mở PR, chưa merge,
chưa apply DB, chưa deploy API/Web, chưa build Desktop / App Server, iOS chưa làm (để sau như mục 8).

| Phần | Ở đâu | Kiểm |
| --- | --- | --- |
| Đợt 0 + hàm đọc DB [V786](../migrations/migration_v786_campaign_history_data.sql) | [CAMPAIGN_HISTORY_DATA_V786.md](CAMPAIGN_HISTORY_DATA_V786.md): xếp kết quả theo lịch sử (ghi chú data hầu như không có mã); 200 chiến dịch / 13 nghìn data ~10 giây trên DB thật | `sh scripts/campaign-history-data/test.sh` (30 ca) |
| Hợp đồng dùng chung | WebApp `packages/control-api/src/campaignHistoryData.ts` = akaAgent `src/shared/campaignHistoryData.ts` (cùng md5) | WebApp `campaignHistoryData.test.ts` |
| Desktop | IPC `campaign-history:read`, `components/CampaignHistoryData/`, đường vào ở form tạo, form Agent, Thêm data (SĐT: "Nguồn khác ▾ → Từ chiến dịch cũ"; bạn bè: nút cạnh "Chọn bạn bè Zalo"; khách hàng cũ: nút "Chọn khách hàng cũ Zalo" mở form mới); Xuất Excel; nhãn "Đang là bạn bè" | `node scripts/run-campaign-history-data-ui-smoke.cjs` (10 nhóm), `CAMPAIGN_HISTORY_SMOKE=1 ELECTRON_DISABLE_SANDBOX=1 AKA_SMOKE_SKIP_SCREENSHOT=1 xvfb-run -a node scripts/run-campaign-data-validation-ui-smoke.cjs` (4 nhóm, form thật) |
| Web / API | `POST /campaigns/history-data` (mọi loại tài khoản Zalo), `apps/web/src/features/campaignHistory/`, đường vào ở `CampaignFormPage` và `CampaignAddDataModal` | route 5 ca, modal 6 ca, form + Thêm data |
| Engine dùng UID (mục 5.1) | `packages/campaign-engine/src/zalo/phoneReuseUid.ts`, bước `reuse_uid` trước Tìm SĐT, cổng Desktop `uidBelongsToAccount` / `phoneReuseUidEnabled`; công tắc `campaign.phone_reuse_uid` ([V787](../migrations/migration_v787_campaign_phone_reuse_uid_setting.sql), dữ liệu, đặt `off`) | `node scripts/campaign-engine-phone-reuse-uid-smoke.cjs` (8 nhóm) |

Song song cùng ngày 14/12, Codex làm nút "Chọn khách hàng cũ" cho chiến dịch SĐT (V780, chỉ khách gửi thành công, chỉ lấy SĐT);
hai nút cùng có, không thay nhau.

Còn lại / giới hạn:

- **V786 + V787 đã apply akachat 22:46 VN 14/12/2026** theo yêu cầu ("Có áp đi"; sổ `20261214154637` / `20261214154658`, md5 sổ = tệp, không apply lại; [biên nhận](../migrations/snapshots/campaign-history-v786-v787/apply-receipt.json)). Code đã merge 14/12/2026: akaAgent `dev_3` #1021, WebApp `dev_1` #421, ChatApi `dev` #274. Còn: deploy API/Web → build Desktop + App Server → merge nhánh ChatApi
  (sau khi akaAgent vào `dev_3`) rồi deploy `worker`. Công tắc `campaign.phone_reuse_uid` vẫn `off`, thiếu dòng cũng là tắt.
- Chiến dịch SĐT nhiều tài khoản: tài khoản gốc của từng SĐT chỉ nhớ trong bộ nhớ form; mở lại bản nháp thì các dòng đó lưu
  không UID (an toàn, chỉ tra số).
- Lúc chạy bằng UID, lượt nhận data vẫn cần thao tác Tìm SĐT không bị khoá / còn lượt (claim không đổi), và không trừ lượt Tìm SĐT.
- Chưa chạy với DB thật (hàm chưa apply) và chưa chạy trong app thật.

### 10.1 Kiểm thử lặp (14/12/2026)

Người dùng 14/12 yêu cầu kiểm thử lặp tới ít nhất 3 vòng sạch (lỗi: Fable 5.2 lên phương án, Opus 5.5 sửa). Bốn bộ kiểm, mỗi bộ nhận hạt giống:

| Bộ | Lệnh | Kiểm gì |
| --- | --- | --- |
| Hàm DB | `PG_MODULE_DIR=<thư mục có pg> sh scripts/campaign-history-data/fuzz/round.sh <seed> [<mẫu thật>]` | V786 trên PG16 locale ICU en-US so với mô hình độc lập; ~11 nghìn data mô phỏng + data sai lệch + ~140 yêu cầu sai kiểu; mẫu thật 5 nhân viên / 75 chiến dịch / 7.986 data đã ẩn danh (ngoài repo, lấy bằng `fuzz/real-sample-sql.cjs`, chỉ đọc) |
| Hợp đồng, engine, Desktop | `node scripts/campaign-history-data/contract-fuzz/round.cjs --seed N` | chuẩn hoá yêu cầu, SĐT theo form, kế hoạch thêm data, bước dùng lại UID (cả `runUnit` thật), mã lỗi + chỗ đọc của Desktop |
| API Web | WebApp `node scripts/campaign-history-fuzz/run.cjs --seed N` | 3.000 thân yêu cầu / kết quả RPC, mã HTTP, hàng đợi, huỷ / ngắt kết nối |
| Giao diện | `node scripts/campaign-history-data/ui-fuzz/round.cjs --seed N --platform desktop|web|electron` (`selfcheck.cjs` kiểm chính bộ kiểm bằng bản cố tình hỏng) | thao tác ngẫu nhiên trên form thật, so với mô hình: data thêm vào form, số đếm, lỗi + Thử lại, Esc, bố cục 1280×720 / 1024×640 |

Lỗi tìm ra và đã sửa:

- **Nặng:** `zalo_users.is_fr` trên DB thật là integer, V786 so kiểu boolean nên mọi yêu cầu xem theo khách sẽ lỗi 42804 (bài kiểm cũ khai sai kiểu). Sửa `is_fr = 1`; preflight kiểm kiểu 47 cột (`campaign_history_preflight_columns`).
- V786: thiếu `groupBy` chạy nhầm kiểu xem theo khách; tab / NBSP / chữ JSON không phải chuỗi được coi là có tên / SĐT / UID; yêu cầu sai kiểu ra lỗi nội bộ 22P02 / 22003 / 22008 (nay chỉ `campaign_history_*` SQLSTATE 22023, thêm `campaign_history_cursor`, `campaign_history_request`); 200 chiến dịch chọn theo id thay vì ngày tạo; tiêu đề lý do lấy tuỳ ý; UID tìm phân biệt hoa thường.
- Desktop biến mọi lỗi DB thành câu chung (lỗi postgrest là object thường); đọc bị huỷ / ngắt kết nối giữ chỗ đọc ~60 giây; Web báo 400 cho lỗi mạng; bảng mã lỗi Desktop / Web lệch (nay một bảng `campaignHistoryDbFailure` trong hợp đồng); tìm kiếm có NUL / nửa emoji ra lỗi DB; con trỏ không kiểm; SĐT JS lệch DB ~23% kiểu số (nay chép đúng `normalizeVietnamMobilePhone` của form); `uid` / `uid_0` coi là hai người; mở form bạn bè / khách hàng cũ không có tài khoản thì đọc mọi tài khoản.
- Bước dùng lại UID: đọc hồ sơ treo làm đóng data; tin hồ sơ / UID của mình không chứng minh được. Nay mọi nghi ngờ quay về Tìm SĐT, cần `ownZaloUid` hợp lệ khác UID data, `globalId` không rỗng, SĐT data không rỗng.
- Giao diện: "Đang đọc…" đứng mãi khi lỗi, không Thử lại; số đếm cũ còn sau lỗi; "Chọn cả N" lệch số chọn được; Web giữ chiến dịch ngoài phạm vi sau khi đổi tài khoản / ngày; Esc không đóng; tên dài đẩy lệch cột; bỏ hết ô Kết quả gửi `[]`; Web cho chọn dòng không thêm được; ô số ngày / số lần gửi không giới hạn (nay chỉ nhận chữ số, giữ trong 3.650 / 10.000).

Vòng cuối: hạt giống 11, 12, 13 qua cả bốn bộ (thêm mẫu thật, Electron thật) đều 0 lỗi, không phải sửa bộ kiểm giữa chừng; mọi mẫu từng gây lỗi chạy lại sạch. Chậm nhất hàm DB 577 ms (ids, ~11 nghìn data, máy cục bộ). Kiểm thêm: `test.sh` 114 ca, Desktop smoke 20 ca, Web vitest 1.936 đạt.

Chữ mới cho khách anh đã duyệt 14/12/2026 ("Theo khuyến nghị của bạn"): "Đang có nhiều lượt đọc cùng lúc. Vui lòng thử lại sau ít giây."; "Đọc data quá lâu. Hãy chọn khoảng ngày ngắn hơn hoặc ít chiến dịch hơn rồi thử lại."; "Bỏ {n} dòng thuộc tài khoản Zalo khác."; "Bạn không có quyền đọc data của tài khoản hoặc chiến dịch này."; "Thử lại"; "{n} dòng không chọn được.".

Các quyết định anh đồng ý cùng lúc:

- Hết chỗ đọc: API trả 503, form tự thử lại 2 lần rồi mới báo.
- Tham số sai: API trả 400, không tự sửa giá trị.
- Engine chỉ dùng UID có sẵn khi biết UID Zalo của chính tài khoản gửi (`ownZaloUid`) và hồ sơ đọc được có Global ID; thiếu một trong hai thì tra số như cũ.
- Ô số ngày / số lần gửi chỉ nhận chữ số, tự giữ trong khoảng cho phép.

### 10.2 Hoàn thiện (14/12/2026)

Anh: "Theo khuyến nghị của bạn. Hãy hoàn thiện" (Fable 5.2 lên phương án, Opus 5.5 làm):

- `oldPhoneCustomers.ts` của Desktop (`src/main/data/filters/`) và Web (`apps/api/.../aka-agent-control/`) dùng bộ ngắt riêng như `campaignHistoryData.ts`: lượt đọc bị thay / huỷ / ngắt kết nối không còn giữ chỗ đọc 60 giây, chỗ được trả khi câu đọc trên DB kết thúc (bộ điều phối dùng chung với bộ lọc cột). Lỗi không có quyền (42501) nay hiện đúng câu đã có "Không thể truy cập tài khoản hoặc chiến dịch đã chọn." (trước luôn ra câu lỗi chung). Kiểm `node scripts/old-phone-customers/reader-smoke.cjs` (12; bản cũ hỏng 3), WebApp `oldPhoneCustomers.test.ts`.
- Mất mạng mà yêu cầu chưa rời máy (không phân giải được tên miền, không mở được kết nối: ENOTFOUND, EAI_AGAIN, ECONNREFUSED, ENETUNREACH, EHOSTUNREACH, ENETDOWN, EADDRNOTAVAIL, ETIMEDOUT, UND_ERR_CONNECT_TIMEOUT) thì trả chỗ đọc ngay (`FilterRequestNotSentError` / `filterRequestNeverSent` ở cả hai bản `filterReadCoordinator.ts`), chỉ áp cho form này và form khách hàng cũ, câu cho khách không đổi. Mọi trường hợp khác (đứt sau khi đã gửi, TLS, huỷ) vẫn giữ 60 giây vì không biết DB đã chạy hay chưa; bộ lọc cột giữ nguyên. Kiểm `node scripts/column-filters/not-sent-probe.cjs` (bài báo động dùng postgrest-js thật: nâng thư viện đổi chữ lỗi thì bài hỏng), WebApp `filterReadCoordinator.test.ts`.
- Fly: ChatApi nhánh `claude/sleepy-carson-14wsgo` (`8a20a6b`, chưa merge / deploy) chép lõi engine (`sync-campaign-engine.cjs`, khớp 71 tệp) và cài hai cổng: `CampaignEngineRepository.isZaloUidOfAccount` (một lượt đọc `zalo_users` theo chỉ mục, nhận cả hậu tố `_0`) và công tắc `campaign.phone_reuse_uid` đọc qua REST bằng khoá service role, giữ 60 giây (`phoneReuseUidSwitch.ts`). Đây là lần đầu ChatApi đọc thẳng một bảng qua REST (vai trò `aka_agent_chat_api` không đọc được `auto_system_settings`; cách khác cần migration thêm khoá vào `aka_agent_chat_aux_settings`). `npm run verify` 4.005 bài đạt. Nhánh ChatApi chỉ được vào `dev` sau khi nhánh akaAgent vào `dev_3`, không thì lần chép lõi sau bỏ mất bước dùng UID.
- Bài `OLD_PHONE_SMOKE=1 node scripts/run-campaign-data-validation-ui-smoke.cjs` hỏng ở bước bấm "Đọc lại" (hạn 1 giây) cả trên commit trước và trên `dev_3`: lỗi có sẵn của bài kiểm, không do thay đổi này.
