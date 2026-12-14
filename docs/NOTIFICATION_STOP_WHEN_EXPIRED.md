# Dừng thông báo khi tổ chức không còn gói nào còn hạn (V794)

Người dùng yêu cầu 14/12/2026 (từ phiên SqlServerDashboard, rà mọi email akaBiz gửi khách): hỏi khách hết hạn có còn nhận email
thông báo của app và Trợ lý aka không, chốt **"Chọn a"** (dừng khi tổ chức không còn gói nào còn hạn), rồi "Hãy thực thi phương án
này cho đến khi xong thì thôi". Ba điểm chưa chốt riêng lấy theo đề xuất: ân hạn 3 ngày, dừng email + đẩy, gói nào cũng tính.

**Trạng thái (14/12/2026): V794 bản 2 ĐÃ ÁP lên akachat 19:20:52 VN theo yêu cầu người dùng ("Áp đi sau đó pr và mege"), công
tắc `notifications.expired_stop` ĐÃ BẬT `on` 19:21:26 VN; mã merge `dev_3`.** Biên nhận ở mục 5a. Không sửa API, Web, iPhone, Desktop.

## 1. Vì sao (đo trên akachat 14/12/2026)

"Hết hạn" = tổ chức mà mọi dòng `org_organization_product` chưa xoá đều quá ngày hết hạn (ngày Việt Nam); không tính tổ chức 1.

| 7 ngày gần nhất | Còn hạn | Hết hạn |
| --- | --- | --- |
| Chào ngày mới: tin dựng | 8.786 | 9.038 |
| Chào ngày mới: tin được xem | 1.103 (12,6 %) | 15 (0,17 %) |
| Chào ngày mới: email đã gửi / người | 6.781 / 1.009 | 2.884 / 420 |
| Trợ lý aka nhắc việc: email đã gửi / người | 1.522 / 381 | 56 / 12 |

- Hai hàm quyết định việc gửi (`private.aka_agent_notification_schedule_reports`, `private.aka_agent_notification_fanout`) chỉ hỏi
  `public.aka_agent_app_access_staff_allowed(staff, 'akaAgent')`. Hàm đó chỉ xét hạn gói với tổ chức tách quyền (có akaBiz Chat,
  26 tổ chức); mọi tổ chức khác luôn trả `true`.
- Tổ chức hết hạn đăng nhập Web bị chuyển sang cổng gia hạn nên không vào được Cài đặt → Nhận thông báo; họ chỉ còn link "Từ chối
  nhận email thông báo" ở chân thư ([NOTIFICATION_EMAIL_OPT_OUT.md](https://github.com/aligoinc/akaAgentWebApp/blob/dev_1/docs/NOTIFICATION_EMAIL_OPT_OUT.md),
  trang công khai, không cần đăng nhập). Cơ chế đó giữ nguyên.
- `skipWhenIdle = false` là chủ ý (chốt 30/11/2026: "người không có chiến dịch vẫn nhận Chào ngày mới") và **không đổi** với khách
  còn hạn. V794 chỉ thêm ngoại lệ cho khách hết hạn.

## 2. Hành vi khi công tắc bật

Một quy tắc: tổ chức không còn dòng gói nào (chưa xoá) có ngày hết hạn ≥ hôm nay − số ngày ân hạn thì:

| Loại tin | Kết quả |
| --- | --- |
| Chào ngày mới, báo cáo định kỳ | Không tạo tin (không dựng, không email, không đẩy, không hiện trong app) |
| Trợ lý aka, chiến dịch / tài khoản / nhóm khách đổi trạng thái, gói sắp hết hạn | Tin vẫn ghi trong app; `email_state` / `push_state` = `skipped`, `last_error` = `package_expired`, không tạo lượt gửi |
| `system.verify_email`, `system.test` | Gửi như trước |

- Gói nào cũng tính (kể cả dùng thử, aka Map, akaBiz Chat); còn một gói còn hạn là nhận đủ.
- Ngày so theo giờ Việt Nam như `private.app_access_packages`. Ân hạn 3: hết hạn ngày D thì nhận tới hết ngày D + 3.
- Gia hạn / mua lại: nhận lại từ mốc kế tiếp, không dồn tin (`next_run_at` vẫn nhảy đều trong lúc bị chặn).
- Người đã bấm từ chối trước đó: gia hạn xong vẫn không nhận email (địa chỉ đã bị bỏ khỏi danh sách).
- Nhân viên bị khoá: vẫn `staff_not_allowed` (xét trước `package_expired`). 26 tổ chức tách quyền: cổng sẵn có chặt hơn, giữ nguyên.
- Tổ chức không có dòng gói nào: bị chặn (14/12/2026 không có nhân viên nào thuộc nhóm này đang bật thông báo).
- Không biết tổ chức (`NULL`): không chặn. Tin đã xếp hàng gửi trước lúc bật: vẫn gửi nốt.

## 2b. Bản 2 (sau vòng kiểm thử 14/12/2026): thêm ba hàm Trợ lý aka

Vòng kiểm thử tìm ra trên production chỉ 4 hàm INSERT vào `auto_notification_deliveries` (cộng hàm từ chối nhận chỉ chuyển
sang `skipped`), trong đó ba hàm tự tạo lượt gửi không qua fanout nên bản 1 của V794 không chặn: `private.aka_agent_proactive_emit`
(Trợ lý aka chủ động, đẩy + email; 7 ngày tới 14/12: 56 email / 12 người thuộc tổ chức hết hạn), `private.aka_agent_ai_assistant_notify`
(kết quả Trợ lý aka / Hẹn lịch aka, đẩy + email kể cả lịch khách tự bật email) và `private.ai_core_emit` (phiếu Trung tâm AI, chỉ
đẩy). Phương án do Fable 5.2 lập, Opus 5.5 thực thi (theo yêu cầu người dùng): sửa thẳng V794 (chưa áp) thay vì V795 — một công
tắc, một lần duyệt, và gỡ V794 không để ba hàm gọi một hàm đã xoá. Mỗi hàm thêm đúng một dòng
`AND private.aka_agent_notification_org_active(st.organization_id, <giờ>)` vào `v_allowed`; bị chặn thì như nhân viên bị khoá sẵn
có của hàm đó: tin vẫn trong app, không lượt gửi, `email_state` / `push_state` = `none`, KHÔNG đánh dấu `package_expired` (trang
thống kê muốn thấy lý do thì cần thêm một UPDATE mỗi hàm — chưa làm). md5 đích: emit `458a7ac2…` → `46a7e85b…`, notify `5fe1f904…`
→ `c6c2c0a8…`, core `e6b45a55…` → `33a8301d…`; `schedule_reports` / `fanout` không đổi.

Hệ quả cần biết: khách hết hạn có lịch Hẹn lịch aka bật email thôi nhận email + đẩy kết quả (tin vẫn trong hộp Trợ lý aka); Trợ lý
aka chủ động / Hẹn lịch / Trung tâm AI của tổ chức hết hạn VẪN chạy AI và ghi tin vào app (tốn chi phí, ngoài phạm vi V794).
Ngay trước khi áp: chạy lại truy vấn "hàm nào INSERT vào auto_notification_deliveries" (chỉ đọc) — phải đúng 4 hàm trên, md5 như
bảng; bản vá ngoài kho dựng lại từ thân V697 / V739 sẽ xoá dòng V794.

## 3. DB (V794)

Không thêm bảng, không thêm cột. Một giao dịch:

- Hàm mới `private.aka_agent_notification_org_active(p_org bigint, p_now timestamptz) RETURNS boolean` (`STABLE SECURITY DEFINER`,
  `search_path = pg_catalog, public`, chỉ chủ hàm gọi được). Đọc theo chỉ mục `idx_org_product_org`.
- `schedule_reports`: thêm `AND private.aka_agent_notification_org_active(st.organization_id, p_now)` vào `v_allowed`
  (md5 `pg_get_functiondef` `c72d5b23…` → `eb10ef5a…`).
- `fanout`: thêm nhánh `package_expired` ngay sau nhánh `staff_not_allowed` (md5 `461b803b…` → `a4cde0e7…`).
- Hai dòng `auto_system_settings`:

| Khoá | Lúc áp | Ý nghĩa |
| --- | --- | --- |
| `notifications.expired_stop` | `off` | `on` / `true` / `1` / `yes` = chặn; giá trị khác, dòng tắt hoặc mất dòng = như trước V794 |
| `notifications.expired_grace_days` | `3` | Số ngày sau ngày hết hạn vẫn gửi; 0 = dừng từ hôm sau; không phải số thì dùng 3; tối đa 365 |

Cách dựng như V724: đọc định nghĩa đang chạy, khoá md5 bản đọc 14/12/2026, thay đúng một chỗ mỗi hàm, kiểm md5 đích và thuộc tính
hàm không đổi; khác bản đã đọc thì dừng, huỷ cả giao dịch. Không sửa `aka_agent_app_access_staff_allowed`.

Gỡ: [rollback_v794](../migrations/rollback_v794_notification_stop_when_expired.sql) trả hai hàm về đúng md5 cũ, xoá hàm mới và
hai dòng cài đặt. Dừng tạm thì không cần gỡ: đặt công tắc về `off`.

## 4. Kiểm chứng (14/12/2026)

- **Postgres 16 cục bộ**: `NOTIFY_PG_TMP=<thư mục user postgres đọc được> bash scripts/notification-expired-stop/smoke_v794.sh`.
  Hai hàm cục bộ (dựng từ V457 … V621) trùng md5 production trước khi áp. 37 ca hành vi: công tắc tắt như cũ; bật với còn hạn /
  hết hạn 1, 3, 4 ngày / nhiều gói còn một / gói xoá mềm / không có gói / hết hạn đúng hôm nay / `is_deleted` NULL / nhân viên
  khoá; ân hạn 0, 7, không phải số, âm, quá lớn; gia hạn lại; ranh giới nửa đêm giờ Việt Nam; mọi giá trị công tắc; fanout với
  tin thường, Chào ngày mới tạo trước lúc bật, thư xác nhận, thư thử. 7 chốt chặn của migration: áp lại, gỡ, gỡ lần hai, sổ đã
  có V794, hàm khác bản đã đọc (huỷ cả giao dịch), dòng cài đặt trùng khoá, áp lại sau khi gỡ.
- **Hồi quy**: bộ `scripts/notification-daily-reports/v621_tests.sql` chạy trên nền đã có V794, công tắc `off` và `on`: 47 / 47.
- **Đối chiếu chỉ đọc trên akachat** (không tạo gì): với mọi nhân viên đang bật Chào ngày mới, biểu thức của hàm mới so với một
  cách tính độc lập (hạn muộn nhất của tổ chức) lệch **0**. Với ân hạn 3: 2.632 người đang được lập tin → còn 1.414, chặn 1.218;
  email Chào ngày mới còn 1.098, chặn 372. Không nhân viên tổ chức 1 nào bị chặn; không nhân viên / tin nào thiếu tổ chức.
- Trang từ chối của API đang chạy: `GET https://agent.akabiz.net/api/aka-agent/notifications/email-opt-out` với mã sai trả trang
  400 "Link không hợp lệ hoặc đã hết hạn". Chưa thử được link thật (cần một thư thật); chưa chạy thử trên akachat (mục 5, bước 2).

## 4b. Vòng kiểm thử (14/12/2026, người dùng yêu cầu: tới khi 3 vòng liền không còn vấn đề)

Bộ kiểm ở `scripts/notification-expired-stop/vong/` (chỉ cụm Postgres tạm nền V739 + mã dựng thư của akaAgentWebApp; mẫu
production đã ẩn danh nằm ngoài repo, không commit). Một vòng: `tron_vong.sh <số vòng>`.

| Lớp | Nội dung | Đáp án |
| --- | --- | --- |
| 1 tổng hợp (`vong.py`, `vong.sh`) | 5 seed / vòng, mỗi seed ~250–400 tổ chức, ~500 nhân viên, ~1.000–1.500 tin đủ loại, 20–50 lần từ chối trước + sau khi xếp gửi; cố tình sai: email viết hoa / khoảng trắng / NBSP / trùng / dùng chung hai người, đã xác nhận ngoài danh sách nhận, hơn 5 địa chỉ, `is_deleted` NULL, `is_active` NULL, nhân viên không tổ chức, tin mang tổ chức khác nhân viên, gói không ngày hết hạn, ranh giới nửa đêm giờ VN, công tắc / ân hạn giá trị lạ, từ chối sai tổ chức / địa chỉ hỏng, máy iPhone hết phiên / thu hồi / tắt, trần email / đẩy mỗi giờ, chế độ dry_run | Viết lại theo đặc tả bằng Python, không dùng lại biểu thức SQL: lập lịch, fanout, từ chối nhận, cài đặt sau từ chối |
| 1 mẫu production (`vong.py that`) | 2 mẫu ẩn danh (278 và 248 nhân viên: còn hạn, hết hạn, sát ân hạn, đã từ chối), email thay bằng mã băm, ngày hết hạn chỉ còn số ngày lệch | như trên |
| 2 Trợ lý aka (`vong_tro_ly.py`) | 3 seed / vòng, 350–600 lần gọi `proactive_emit` (new / remind), `ai_assistant_notify` (lịch bật / tắt email, tắt chuông, lượt hỏi thường), `ai_core_emit` | như trên |
| Nội dung email (`noi_dung_email.ts`) | 1.500 thư / vòng qua `NotificationWorker.buildEmail` thật, đủ 10 loại tin, chữ xấu (thẻ HTML, nháy, &, emoji, 2.000 ký tự, mục rỗng) | Tới đúng địa chỉ, tiêu đề giữ nguyên, header List-Unsubscribe one-click, link từ chối ở HTML + bản chữ giải ra đúng nhân viên / tổ chức / địa chỉ / loại / mã tin, câu "Bạn nhận email này vì…", nút đúng loại, chữ khách được thoát HTML, không undefined / NaN |
| smoke V794 | 37 ca + 9 chốt chặn | |

Chứng minh bộ kiểm bắt được lỗi: 6 đột biến lớp 1 (gỡ V794, so ngày theo UTC, quên gói đã xoá, từ chối không bỏ thư chờ, fanout
bỏ công tắc email cài đặt, ân hạn lệch 1 ngày) cho 3–1.045 lệch; 4 đột biến lớp 2 (bỏ điều kiện ở từng hàm, gỡ V794) cho 11–60 lệch.

| Vòng | Kết quả |
| --- | --- |
| 1 | **Lỗi thật**: ba hàm Trợ lý aka đi vòng V794 (lớp 2 với V794 bản 1: 60 lệch) → sửa (mục 2b), chạy lại: 0 lệch. Lỗi giả của bộ kiểm: mã ký base64url trong link đôi khi chứa "NaN" → bỏ link trước khi soát; chạy lại seed cũ 0 lỗi |
| 2 | Lệnh chạy vòng để lọt biến môi trường làm phần "tổng hợp" dùng mẫu production → sửa lệnh, chạy lại: sạch |
| 2, 3, 4 | **Sạch cả ba vòng liền**: lớp 1 tổng hợp 15 seed (~37.000 mục), mẫu production 4 lần (~5.600 mục), lớp 2 9 seed (~4.200 lần gọi), nội dung 4.500 thư, smoke PASS |

Soát chỉ đọc trên production (14/12/2026): 0 thư gửi sau khi người nhận từ chối; 0 thư gửi khi kênh email / loại tin đã tắt từ
trước; 0 thư tới địa chỉ chưa xác nhận; 0 địa chỉ lưu "bẩn" (khoảng trắng / NBSP / chữ hoa) có thể làm từ chối không bỏ được;
nội dung 21.054 thư 14 ngày: 0 tiêu đề rỗng / sai đầu "[akaBiz]", 0 chữ "undefined / NaN / null / {{ }}", 0 thẻ HTML; 3 tiêu đề có
hai dấu cách liền là do tên chiến dịch khách tự đặt (giữ nguyên); 5.110 thư Chào ngày mới 14 ngày tới tổ chức hết hạn (V794 chặn).
Bộ test sẵn có của module thông báo trong akaAgentWebApp: 137 / 137.

## 5. Thứ tự đưa lên

1. Người dùng duyệt SQL. Áp `migration_v794_notification_stop_when_expired.sql` lên akachat (tên sổ = tên tệp). Số V794 là số trống
   kế tiếp lúc viết; nếu sổ đã có V794 của việc khác thì đổi số trước khi áp.
2. Kiểm sau khi áp: md5 hai hàm = đích, công tắc `off`, một lượt tick không lỗi. Gọi
   `private.aka_agent_notification_org_active` với vài tổ chức còn hạn / hết hạn (chỉ đọc).
3. Bật (nên buổi chiều, để sáng hôm sau là lượt Chào ngày mới đầu tiên theo quy tắc mới):
   `UPDATE public.auto_system_settings SET value = 'on', updated_at = now() WHERE key = 'notifications.expired_stop';`
4. Ba buổi sáng kế tiếp: đếm Chào ngày mới theo nhóm còn hạn / hết hạn, đếm `last_error = 'package_expired'`, xác nhận khách còn
   hạn nhận đủ (khoảng 1.100 email).

Dừng khẩn cấp: `UPDATE … SET value = 'off' …` (có hiệu lực từ lượt kế tiếp).

## 5a. Biên nhận áp + bật (14/12/2026)

- Trước khi áp (chỉ đọc): năm hàm đúng md5 nguồn (`schedule_reports` `c72d5b23…`, `fanout` `461b803b…`, `proactive_emit`
  `458a7ac2…`, `ai_assistant_notify` `5fe1f904…`, `ai_core_emit` `e6b45a55…`), sổ chưa có V794 (lớn nhất V793), chưa có hàm mới /
  hai dòng cài đặt, đúng 4 hàm INSERT vào `auto_notification_deliveries`.
- Áp bằng `apply_migration`, tên sổ = tên tệp: `20261214122052 / migration_v794_notification_stop_when_expired`; nội dung = tệp bỏ hai
  dòng `BEGIN;` / `COMMIT;` (md5 tệp `d74e5043…`). Không áp lại.
- Sau khi áp: năm hàm đúng md5 đích (`eb10ef5a…`, `a4cde0e7…`, `46a7e85b…`, `c6c2c0a8…`, `33a8301d…`), hàm mới md5
  `f08c7a0e…` quyền `{postgres=X/postgres}`, công tắc `off`, ân hạn `3`.
- Chạy thử trên production trong giao dịch tự huỷ (bật công tắc rồi huỷ): nhân viên đang bật Chào ngày mới được phép 2.632 → còn
  1.414 theo hàm thật, cách tính độc lập (hạn muộn nhất của tổ chức) cũng 1.414, lệch 0; nhân viên tổ chức 1 bị chặn 0.
- Bật: `notifications.expired_stop = on` lúc 19:21:26 VN. Lượt Chào ngày mới đầu tiên theo quy tắc mới: 07:00 VN 15/12/2026.
- Theo dõi: ba buổi sáng 15–17/12 đếm Chào ngày mới theo nhóm còn hạn / hết hạn, `last_error = 'package_expired'`, lượt gửi
  `assistant.*` của tổ chức hết hạn phải bằng 0.

## 6. Ảnh hưởng tới số liệu

- Trang aka noti app của SqlServerDashboard: số tin "Tạo" của Chào ngày mới giảm khoảng một nửa, tỷ lệ xem tăng vì mẫu số chỉ còn
  khách còn hạn. So trước / sau phải ghi chú mốc bật.
- Email thông báo giảm khoảng một phần tư; hộp thư gửi bớt tải khung 06:00–08:00.
