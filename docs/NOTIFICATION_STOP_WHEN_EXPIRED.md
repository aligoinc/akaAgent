# Dừng thông báo khi tổ chức không còn gói nào còn hạn (V794)

Người dùng yêu cầu 14/12/2026 (từ phiên SqlServerDashboard, rà mọi email akaBiz gửi khách): hỏi khách hết hạn có còn nhận email
thông báo của app và Trợ lý aka không, chốt **"Chọn a"** (dừng khi tổ chức không còn gói nào còn hạn), rồi "Hãy thực thi phương án
này cho đến khi xong thì thôi". Ba điểm chưa chốt riêng lấy theo đề xuất: ân hạn 3 ngày, dừng email + đẩy, gói nào cũng tính.

**Trạng thái: mã trên nhánh `claude/gracious-galileo-y26uuy`. [V794](../migrations/migration_v794_notification_stop_when_expired.sql)
CHƯA áp lên akachat; áp phải có người dùng duyệt.** Áp xong công tắc vẫn `off` (chưa đổi hành vi); bật là một bước riêng.
Không sửa API, Web, iPhone, Desktop.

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

## 6. Ảnh hưởng tới số liệu

- Trang aka noti app của SqlServerDashboard: số tin "Tạo" của Chào ngày mới giảm khoảng một nửa, tỷ lệ xem tăng vì mẫu số chỉ còn
  khách còn hạn. So trước / sau phải ghi chú mốc bật.
- Email thông báo giảm khoảng một phần tư; hộp thư gửi bớt tải khung 06:00–08:00.
