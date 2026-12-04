# Phương án Fanpage: đăng một bài lên nhiều Page cùng lúc

**Bản 2, 04/12/2026, đã chốt 7 câu theo đề xuất. Chưa code, chưa đổi gì trên production.** Bản thiết kế 3 màn (chưa duyệt): https://claude.ai/artifact/V8ivsbB7ycKypfRHoTajkD Số đo là đọc chỉ đọc trên akachat ngày 04/12/2026 (câu SQL ở mục 9).

Lịch sử:

- Bản 1 (04/12, anh: "Fanpage: tự nhắn tin qua Page, đăng một bài lên nhiều Page cùng lúc. Nghiên cứu phương án này"): đề xuất đợt 1 trên Desktop
  (đăng nhiều Page + nhắn lại khách inbox nhiều Page) và đợt 2 qua app Meta (tự trả lời, nhắn người comment, đăng từ Web).
- Bản 2 (04/12, anh chốt): **bỏ đợt 2** (không làm app Meta), **bỏ phần inbox**, **đồng ý đợt 1**, **lịch đăng theo cơ chế hẹn giờ hiện tại** của chiến dịch
  (không dùng hẹn giờ của Facebook). Anh hỏi vì sao mỗi nick một chiến dịch mà không phải một chiến dịch cho mọi nick, mọi Page: trả lời ở mục 4.

- Chốt bản 2 (04/12, anh: "Đồng ý theo đề xuất cả 7 câu, giữ inbox cũ"): cả 7 câu mục 8 lấy theo đề xuất; giữ nguyên loại inbox Page cũ.
  Anh yêu cầu bản thiết kế cùng ngày: 3 màn (tạo chiến dịch chọn Page của mọi nick, danh sách một dòng cho cả nhóm, chi tiết theo nick và theo Page),
  https://claude.ai/artifact/V8ivsbB7ycKypfRHoTajkD, chưa duyệt.

Phần inbox bỏ khỏi phương án này nghĩa là không sửa gì; loại chiến dịch "Nhắn tin khách inbox page" đang có giữ nguyên như hiện nay.

## 1. Tóm tắt

- "Đăng bài fanpage" (`facebook_page_post`) đã có trên Desktop. Khách thiếu ba thứ: **đăng một bài lên Page của nhiều nick trong một lần tạo**,
  **đăng video**, **các Page đăng gần như cùng lúc** thay vì lần lượt chậm.
- Đề xuất **"chiến dịch gộp"**: khách tạo, xem, sửa, tạm dừng, xoá **một** chiến dịch chứa mọi nick và mọi Page; bên dưới app tự chia thành mỗi nick một
  chiến dịch con. Không đổi bộ chạy, vì toàn bộ hệ thống (DB, bộ chạy, hạn mức, báo cáo, Web) đang dựng trên "một chiến dịch = một nick" (mục 4).
- Lịch đăng dùng đúng phần "Lịch chạy" hiện có (hàng ngày / tuần / tháng, nhiều khung giờ, giờ dừng, ngày kết thúc). Mọi chiến dịch con cùng lịch nên
  mọi nick bắt đầu cùng phút; trong một nick các Page đăng liền nhau. Desktop phải mở lúc tới giờ, như các chiến dịch khác.
- Thêm: đăng video / Reels qua chế độ API, dùng lại mã Business trong lượt (bớt ~15 giây mỗi Page), xoay biến thể nội dung theo Page, hạn mức theo Page,
  một nick bị Facebook đòi nhập mã xác minh thì chỉ nick đó dừng.
- 7 câu ở mục 8 đã chốt theo đề xuất (04/12). Bản thiết kế: https://claude.ai/artifact/V8ivsbB7ycKypfRHoTajkD (chưa duyệt).

## 2. Hiện trạng

### 2.1 Cách chạy

Workflow engine 326, block đọc từ `auto_blocks`:

- Data của chiến dịch là danh sách Page (`uid` = Page ID, chọn từ danh sách Page đã quét của nick, `auto_account_contacts.contact_type = 'page'`).
  Mỗi Page là một data, chạy lần lượt, nghỉ theo "Nghỉ giữa 2 lần".
- Chế độ "API" (mặc định, 100% chiến dịch đang dùng): block `[engine] fb_page_post_api` (2878) mở `business.facebook.com/content_management`, chờ 4 giây,
  đọc mã truy cập Business (`EAAG…`) trong mã trang, đổi sang mã của Page (`GET /{page}?fields=access_token`), tải ảnh lên `/{page}/photos`
  (chưa công bố) rồi đăng `/{page}/feed`. Làm lại cả chuỗi cho **từng Page**. Chỉ nhận ảnh: form chặn video ở chế độ này (`mainMediaSelectionMode`).
- Chế độ "giao diện": đổi danh tính nick sang Page (V663, ~15 giây mỗi lần đổi), đăng như người dùng, rồi đổi về. Có video. 30 ngày: **0 chiến dịch**.
- Chọn nhiều nick trong form: lưu thành **nhiều chiến dịch rời**, mỗi nick một chiến dịch, mặc định "dùng chung data" nên mỗi nick nhận cả danh sách Page,
  kể cả Page nó không quản lý. 90 ngày: 31/980 dòng data (13/507 chiến dịch) là Page không có trong danh sách Page của nick chạy; Facebook trả
  "missing permissions".

### 2.2 Số đo

| | |
|---|---|
| Chiến dịch chạy trong 30 ngày | 219, **6 tổ chức**, 8 nick (90 ngày: 19 tổ chức; từ trước tới nay 28) |
| Ba tổ chức chiếm 98% | 813: 107 chiến dịch, 1,1 Page / chiến dịch · 2303: 90 chiến dịch, 2,4 Page · 238: 19 chiến dịch, 4,5 Page |
| Page mỗi chiến dịch | trung vị 2, tối đa 5 |
| Kết quả 30 ngày | 1.419 lượt: 94,7% thành công, 61 lỗi, 14 thất bại |
| Lỗi chính (5 ngày) | ~42 / ~45 lượt lỗi là "Facebook đang yêu cầu nhập mã xác minh" (không lấy được mã Business, phải nhập mã 2 lớp trên Business) |
| Thời gian | ~20 giây mỗi Page + nghỉ (khoảng cách hai Page liền nhau trung vị 50 giây khi nghỉ 30 giây) |
| Cùng nội dung, nhiều nick (90 ngày) | 35 nội dung được đăng bằng từ 2 nick trở lên, khách tạo tay từng chiến dịch; chỉ 5 lần tạo cùng lúc bằng ô chọn nhiều nick. Tổ chức 813: 3 nick / 318 chiến dịch; 238: 3 nick / 64 |
| Lịch khách dùng (518 chiến dịch, 90 ngày) | hàng ngày ~265, hàng tuần ~150, hàng tháng ~91, nhiều khung giờ 18 |

### 2.3 Page khách đang quản lý

- 1.239 Page (khác nhau trong từng tổ chức) ở 142 tổ chức; **28 tổ chức có từ 10 Page**.
- Mỗi nick: trung vị 3 Page, p90 18, tối đa 112.
- 213 Page (17%) do từ 2 nick trở lên cùng quản lý.
- "Đăng bài vào group bằng Page" (V663) dùng nhiều hơn đăng fanpage: 30 ngày 102 chiến dịch, 33 tổ chức, 68 Page.

### 2.4 Khách hỏi (tin hỗ trợ 90 ngày, `message_gom`)

- "A chỉ dùng 2 tài khoản fb thôi. Nhưng nhiều fanpage." (27/11) · "chạy nhiều page trong 1 tk… tầm 15-20 page" (27/10)
- "tức là không thể dùng 1 tài khoản facebook rồi chạy chiến dịch cho nhiều page hả" (23/09)
- "Anh đang cần đăng nhiều bài (hình & video) lên hàng loạt fanpage & có lịch đăng cho tất cả các page đó." (19/10)
- "đang có nhiều fanpage phần mềm bên mình có đăng trên nhiều fanpage k ạ" (22/10)

## 3. Phạm vi bản 2

Làm: mục 5. Không làm (anh chốt 04/12): app Meta / API chính thức (tự trả lời, nhắn người comment, đăng từ Web không cần Desktop), mọi thay đổi về inbox
Page, hẹn giờ trên Facebook (`scheduled_publish_time`). Cũng không làm ở bản này: nhiều bài khác nhau theo lịch (content calendar), nội dung riêng cho
từng Page, đăng lên Instagram của Page.

## 4. Vì sao mỗi nick một chiến dịch, không phải một chiến dịch cho mọi nick

### 4.1 Hệ thống đang dựng trên "một chiến dịch = một nick"

| Chỗ | Giả định một nick |
|---|---|
| Dữ liệu | `auto_campaigns.account_id` chỉ một nick. Data (`auto_campaign_input_data`) không có cột nick, nên không biết Page nào giao cho nick nào |
| Bộ chạy mới (engine) | Hàm nhận việc `aka_agent_engine_claim_target_v1` từ chối khi nick khác nick của chiến dịch (`IF c.account_id IS DISTINCT FROM v_account_id THEN … 'account_mismatch'`) và lấy data của chiến dịch không lọc theo nick. Hàm này dùng chung cho **mọi** loại chiến dịch Facebook và Zalo (Desktop, VPS, Fly) |
| Bộ chạy cũ (Desktop dưới 9.9) | Giữ chiến dịch bằng **một** mã (`runtime_claim_token`), hai nick không giữ cùng lúc được |
| Bộ lập lịch Desktop | Tìm chiến dịch theo nick (`getPendingCampaigns(account.id)`), nick khác không thấy chiến dịch |
| Trạng thái, ghi chú | Một trạng thái, một ghi chú cho cả chiến dịch. Nick A chạm giới hạn thì hàm nhận việc ghi "chờ xử lý" + câu chờ đè lên lúc nick B đang chạy; chính sách lỗi tạm dừng **cả chiến dịch** |
| Hạn mức, "Lý do đang chờ", tab Hành động, cột Giới hạn lượt, giới hạn tài khoản chạy đồng thời, loại trừ gửi, thông báo, báo cáo | Đều tính theo nick của chiến dịch |
| Quy mô | ~130 hàm DB đọc nick của chiến dịch (đếm bằng tìm chữ trong 276 hàm có `auto_campaigns`, có thể lẫn); ~100 chỗ trong 29 tệp Desktop; ~200 chỗ ở API Web |

### 4.2 Ba cách làm

| | A. Mỗi nick một chiến dịch rời (hôm nay) | **B. Chiến dịch gộp (đề xuất)** | C. Một chiến dịch thật chạy nhiều nick |
|---|---|---|---|
| Khách thấy | N dòng, sửa / dừng / xoá N lần | **Một dòng**, mở ra thấy từng nick, từng Page; sửa / dừng / xoá một lần | Một dòng |
| Bên dưới | N chiến dịch | N chiến dịch con, gắn chung một mã nhóm | Một chiến dịch, data mang nick, nhiều nick cùng giữ |
| Một nick bị đòi nhập mã Business / checkpoint | Chỉ nick đó dừng | **Chỉ nick đó dừng**, nhóm hiện "1/3 nick đang dừng: …" | Chính sách lỗi tạm dừng cả chiến dịch, mọi nick dừng (phải viết lại cách dừng theo nick) |
| Đổi bộ chạy | Không | **Không** | Sửa hàm nhận việc dùng chung mọi loại, hàm kết thúc lượt, bộ lập lịch, bộ chạy cũ (hoặc chặn bản Desktop cũ), ~130 hàm DB |
| Rủi ro cho khách đang chạy loại khác | Không | **Không** (chỉ thêm cột / bảng, không đổi hàm đang chạy) | Cao: mọi chiến dịch Facebook và Zalo đi qua hàm nhận việc bị sửa |
| Việc | Không | Form + danh sách + chi tiết gộp Desktop, vài hàm DB cho thao tác cả nhóm, thông báo gộp | Rất lớn, nhiều đợt, kiểm thử cả hệ thống |

Kết luận: **B** cho khách đúng trải nghiệm "một chiến dịch cho mọi nick, mọi Page" mà không động vào bộ chạy. C chỉ đáng làm nếu sau này nhiều loại chiến dịch
khác cũng cần một chiến dịch chạy nhiều nick (ví dụ đăng group bằng nhiều nick chia nhau danh sách group); khi đó làm riêng một phương án lớn.

## 5. Phương án: chiến dịch gộp "Đăng bài lên nhiều fanpage"

### 5.1 Khách thấy gì

- **Form**: chọn loại "Đăng bài fanpage" → khung "Chọn Page" liệt kê Page của **mọi nick Facebook** của nhân viên, nhóm theo nick, có ô tìm, nút chọn tất cả
  theo nick. Page do nhiều nick cùng quản lý hiện một lần, mặc định nick đầu tiên, cho đổi nick. Không còn bước chọn nick riêng: nick suy ra từ Page đã
  chọn. Nội dung, ảnh / video, lịch chạy, giới hạn nhập **một lần** cho cả nhóm.
- **Danh sách chiến dịch**: một dòng "Đăng bài lên 20 fanpage · 3 nick". Trạng thái gộp: đang chạy nếu có nick đang chạy; tạm dừng nếu mọi nick tạm dừng;
  hoàn thành khi mọi nick xong; nick nào dừng vì lỗi thì dòng ghi "1/3 nick đang dừng". Tiến độ là số Page đã đăng / tổng.
- **Chi tiết**: bảng theo Page (Page, nick, kết quả, link bài) và theo nick (trạng thái, ghi chú, lý do đang chờ). Thao tác từng nick khi cần (tạm dừng /
  tiếp tục riêng nick đó).
- **Sửa**: thêm / bớt Page, đổi nội dung, đổi lịch áp cho mọi chiến dịch con; thêm nick mới thì tạo chiến dịch con mới; bỏ hết Page của một nick thì xoá
  chiến dịch con đó (chặn khi nick đó đang chạy).
- **Tạm dừng / Tiếp tục / Xoá / Nhân bản**: áp cho cả nhóm.
- **Thông báo "chiến dịch hoàn thành"**: một lần khi cả nhóm xong, không phải mỗi nick một lần.

### 5.2 Lịch và "cùng lúc"

- Dùng đúng "Lịch chạy" hiện có. Mọi chiến dịch con cùng lịch nên mọi nick **bắt đầu cùng phút**; các nick chạy song song (mỗi nick một cửa sổ chạy ngầm,
  như hôm nay; "Giới hạn tài khoản Facebook chạy đồng thời" của nhân viên vẫn áp dụng, 04/12 chưa nhân viên nào đặt).
- Trong một nick, các Page đăng liền nhau. Block 2878 dùng lại mã Business đã lấy trong lượt (trang ngầm của nick vẫn đứng ở Business sau Page đầu), bớt
  ~15 giây mỗi Page. Mặc định đề xuất nghỉ ngẫu nhiên 10–60 giây giữa hai Page. Ví dụ 10 Page một nick: hôm nay ~8 phút với nghỉ 30 giây, sau khi sửa
  ~6 phút. Đăng mọi Page trong vài giây làm được nhưng em không đề xuất: cùng một bài lên nhiều Page cùng giây dễ bị Facebook coi là spam.
- Hàng ngày / tuần / tháng có "làm mới data" thì mỗi kỳ đăng lại lên mọi Page (đúng như hôm nay); nhiều khung giờ thì mỗi khung đăng một lượt.

### 5.3 Video, nội dung, hạn mức, lỗi

1. **Video / Reels qua chế độ API**: `/{page}/videos` (tệp lớn tải theo từng phần), `/{page}/video_reels`, bằng mã Page lấy từ mã Business như ảnh.
   **Cần thử thật** (T1). Được thì bỏ chặn video ở form khi chế độ API.
2. **Không giống hệt trên mọi Page**: mặc định xoay biến thể nội dung theo Page, gợi ý bật "AI viết lại mỗi lần" (đã có).
3. **Hạn mức theo Page** cho `fb_post_page`: hôm nay đếm theo (nick, mã thao tác), mặc định 30 / ngày cho cả nick, nên nick có 20 Page đăng 2 bài / ngày
   là chạm trần. Đề xuất đếm theo Page đích (mặc định vài bài / Page / ngày). Cần sửa bộ đếm hạn mức của engine (migration) và Desktop.
4. **Facebook đòi nhập mã Business** (phần lớn lỗi hiện nay): giữ câu hiện tại (đã có mục "Kiểm tra nhập mã xác minh Fanpage"); một Page hỏng vì lý do này
   thì bỏ qua các Page còn lại của **nick đó** trong lượt (cùng một mã), tạm dừng chiến dịch con của nick đó; các nick khác chạy tiếp.
5. **Page không thuộc nick** ("missing permissions", 3% dòng): không còn xảy ra vì mỗi Page chỉ giao cho nick quản lý nó. Lúc chạy mà Page đã rời nick
   (nick mất quyền) thì báo câu riêng "Nick không còn quản lý Page này", không cộng chuỗi lỗi.

### 5.4 Phần đổi

| Phần | Đổi gì |
|---|---|
| DB | Bảng nhóm chiến dịch mới (tên, nhân viên, tổ chức, loại, thời gian) và cột `auto_campaigns.campaign_group_id` (để trống với mọi chiến dịch cũ). Hàm thao tác cả nhóm trong một giao dịch: tạo / sửa / tạm dừng / tiếp tục / xoá / đọc tiến độ gộp. Thông báo hoàn thành bỏ qua chiến dịch con tới khi cả nhóm xong. Hạn mức theo Page. Không sửa hàm nhận việc |
| Block (chỉ dữ liệu) | 2878: dùng lại mã Business trong lượt, video / Reels, câu lỗi "Nick không còn quản lý Page này", bỏ qua Page còn lại khi đòi mã |
| Desktop | Form chọn Page nhiều nick, lưu nhóm; danh sách gộp; chi tiết gộp; thao tác cả nhóm. Cần build |
| Web / iOS | Form Web chưa có loại này (đang khoá "Tạo trên app Desktop"). Danh sách Web: tạm hiện từng chiến dịch con kèm tên nhóm, gộp ở bước sau |

Không dùng lại `creation_bundle_id`: cột này của luồng tạo chiến dịch từ Nhóm data (trạng thái `staged` / `ready`), có trigger kiểm riêng
(`aka_agent_guard_campaign_creation_bundle_group` / `_identity`) và 5 hàm DB khác đọc nó (gắn Nhóm data, đẩy data Nhóm, chi tiết chiến dịch Desktop, kiêm SMS…); dùng chung dễ làm sai luồng đó.

## 6. Thứ tự

1. Thử thật T1, T2 (mục 7) trên tài khoản thử.
2. DB nhóm chiến dịch + hàm thao tác cả nhóm (migration chỉ thêm, apply ngoài giờ làm việc vì làm PostgREST nạp lại schema).
3. Block 2878 (dùng lại mã, video, câu lỗi): có hiệu lực ngay cho mọi bản app đang chạy engine, kể cả chiến dịch rời hôm nay.
4. Desktop: form, danh sách, chi tiết gộp. Build + phát hành.
5. Hạn mức theo Page.
6. Web / iOS hiển thị gộp.

## 7. Cần thử thật trước khi code (tài khoản thử, anh cho phép)

| | Thử gì | Quyết định gì |
|---|---|---|
| T1 | Mã Business nội bộ đăng video thường, video lớn (tải theo phần) và Reels lên Page | Mục 5.3.1 |
| T2 | 3 nick chạy song song, mỗi nick đăng 10 Page liền nhau, nghỉ 10–60 giây; xem có bị checkpoint / đòi mã Business / Facebook gỡ bài không | Mức nghỉ mặc định, hạn mức theo Page |

## 8. Câu đã chốt (04/12, cả 7 theo đề xuất)

1. **Chiến dịch gộp** (một chiến dịch khách thấy, bên dưới mỗi nick một chiến dịch con) thay cho "một chiến dịch thật chạy nhiều nick"? (chốt: có, lý do
   mục 4)
2. Form **bỏ bước chọn nick**, nick suy ra từ Page đã chọn? (chốt: có)
3. Page do nhiều nick cùng quản lý: mặc định nick nào? (chốt: nick đầu tiên trong danh sách nick, cho đổi)
4. Nghỉ giữa hai Page của cùng nick mặc định ngẫu nhiên 10–60 giây? (chốt: có; con số có thể chỉnh sau T2)
5. Bật sẵn xoay biến thể nội dung theo Page? (chốt: có)
6. Hạn mức `fb_post_page` tính theo Page, mặc định bao nhiêu bài / Page / ngày? (chốt: theo Page; con số định sau T2)
7. Có làm luôn chiến dịch gộp cho "Đăng bài vào group bằng Page" (33 tổ chức) và "Đăng bài vào group" nhiều nick không, hay chỉ fanpage trước? (chốt:
   fanpage trước, thiết kế bảng nhóm dùng chung để mở rộng sau)

## 9. Cách đo lại (chỉ đọc)

- Chiến dịch, tổ chức: `auto_campaigns` theo `action_id = 'facebook_page_post'`, `last_run_at` / `created_at`.
- Kết quả: lấy id chiến dịch trước (CTE materialized) rồi `cross join lateral` `auto_campaign_details` theo `campaign_id = c.id` (đừng viết
  `campaign_id + 0`, mất chỉ mục, câu quét cả bảng).
- Mã lỗi: `auto_engine_outcomes` theo `created_at` (chỉ mục), tối đa vài ngày mỗi câu.
- Thời gian mỗi Page: khoảng cách giữa hai dòng kết quả liền nhau của cùng chiến dịch (`lag(created_at)`), nhóm theo `actionLimits.sleepBetweenActions`.
- Page của nick: `auto_account_contacts` `contact_type = 'page'`, `is_delete = false`, ghép `auto_accounts` để lấy tổ chức.
- Cùng nội dung nhiều nick: nhóm theo `(organization_id, md5(content))`, đếm `account_id` khác nhau.
- Chỗ giả định một nick: dòng `account_mismatch` trong `pg_get_functiondef('public.aka_agent_engine_claim_target_v1(jsonb)'::regprocedure)`; đếm hàm
  bằng regex `(c|campaign|ac)\.account_id` trên `pg_get_functiondef` các hàm có `auto_campaigns`.
- Tin hỗ trợ: `message_gom.question_content` theo `created_at` 90 ngày, lọc regex page / fanpage.
