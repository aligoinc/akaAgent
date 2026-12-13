# V761: trả chiến dịch engine "đang chạy" không còn ai giữ về "chờ xử lý"

12/12/2026. Chỉ đổi DB: thay thân `public.aka_agent_engine_close_stale_v1(integer)` (job pg_cron `aka-agent-engine-close-stale`, mỗi phút).
Migration [V761](../migrations/migration_v761_engine_orphan_running_campaign.sql), [bản gỡ](../migrations/rollback_v761_engine_orphan_running_campaign.sql),
sinh bằng `node scripts/build-v761-sql.cjs` (`--check` so file) từ định nghĩa production đọc 12/12/2026.
md5 `205a9972…` → `1ca7ceef…`. Không cần build app, không cần deploy.

**Tình trạng: đã apply akachat 10:58:27 VN 12/12/2026** theo yêu cầu ("apply luôn đi rồi merge"; sổ `20261212035826`, md5 sổ = file `a733e490…`, không apply lại;
[biên nhận](../migrations/snapshots/engine-orphan-campaign-v761/apply-receipt.json)), merge `dev_3` qua PR của nhánh `claude/engine-orphan-running-campaign-2bbf8b`.
Job dọn từ 3,5–11 giây một lần còn 0,15–0,3 giây ngay sau khi apply; chưa có chiến dịch nào cần trả (0 sự kiện tới 11:02).

## Lỗi

Mỗi tài khoản (mỗi làn) chỉ có một dòng `auto_engine_leases`.

1. Nơi chạy mất mạng giữa lượt của chiến dịch A nên lệnh nhả chỗ không tới DB.
2. Lease của A hết hạn sau 180 giây. Job dọn chỉ trả A về "chờ xử lý" khi lease quá hạn thêm 10 phút (`engine.stale_target_minutes`).
3. Trong khoảng đó chiến dịch B cùng tài khoản nhận lượt và ghi đè dòng lease. Không bước nào trả A nữa.

A nằm "đang chạy" mãi, bộ lập lịch không lấy. Qua 00:00, cổng bảo trì đầu ngày đếm A nên **mọi chiến dịch của nhân viên đứng**.
Hai ca thật ngày 11/12/2026: 74447 (tài khoản 8411) và 69406 (tài khoản 13810).

Hai đường khác, hiếm hơn, cùng kết cục (V761 gỡ cả hai): claim bị trigger phân quyền từ chối giữa lượt thì xoá lease mà để chiến dịch "đang chạy";
nơi chạy xin nhả chỗ nhưng DB từ chối vì còn một lượt mất câu trả lời đang mở (tìm ra bằng giả lập dài 12/12).

## Sửa (1): vòng chiến dịch mồ côi ở cuối job

Trả về "chờ xử lý" và ghi một sự kiện `note` (`data.via = 'orphan_campaign'`) khi đủ mọi điều kiện:

- "đang chạy", chưa xoá, không phải SMS / gọi tự động;
- không token bộ cũ, không lease ở làn nào (kể cả lease đã hết hạn), không lượt engine còn mở, không data "đang chạy";
- lần ghi cuối của dòng chiến dịch quá 10 phút;
- **có lượt engine của chính chiến dịch kết thúc sau hoặc đúng lần ghi cuối đó.** Đây là dấu hiệu engine, không phải bộ cũ, đặt "đang chạy" sau cùng:
  engine ghi "đang chạy" và tạo lượt trong cùng một giao dịch, cùng mốc giờ, còn bộ cũ nhận chiến dịch luôn ghi `updated_at = now()`, kể cả bản không ghi token,
  nên lượt bộ cũ đang chạy luôn có lần ghi muộn hơn mọi lượt engine. Đo production 12/12: 373/374 chiến dịch engine đang chạy có dấu hiệu này.

Chỉ đổi trạng thái chiến dịch, không đổi data, lease hay tài khoản, nên không thể gây gửi trùng: data dở do hai vòng đầu của job đóng như trước.
Khoá dòng chiến dịch bằng `SKIP LOCKED` rồi kiểm lại đủ điều kiện; đang có ai giữ thì để phút sau. Mỗi chiến dịch một khối riêng, lỗi ở một chiến dịch
chỉ ghi cảnh báo.

Không sửa hàm nhận lượt: hàm đó rất nóng, B đang giữ tài khoản nên trả A sớm hơn cũng chưa chạy được, và sửa ở đó không phủ đường thứ hai.

Hai ca thật sẽ được trả sau khoảng 10 phút (74447 lúc ~13:51, 69406 lúc ~21:01 ngày 11/12), thay vì đứng tới hôm sau.

## Sửa (2): câu tìm lượt mồ côi không đọc trọn bảng lượt

Phát hiện khi đo job. Câu `EXISTS` của V576 bị Postgres đổi thành phép nối đọc trọn `auto_engine_target_runs` (3,86 triệu dòng) mỗi khi có một lượt mở
quá 2 phút chưa ghi dấu. 24 giờ tới 09:40 VN 12/12: 35 lần job quá 5 giây, 12 lần quá 30 giây, dài nhất 97,8 giây. Trần của job là 120 giây: quá trần thì
cả lần dọn bị huỷ, kể cả sửa (1), và bảng còn lớn lên. Viết lại thành câu con có `LIMIT 1`, đọc 15 phút theo chỉ mục `started_at`: cùng kết quả, ca nặng
nhất thử trên production (55 lượt mở, cửa sổ 30 phút) 0,8 giây.

## Không tự dọn

- Chiến dịch bộ cũ không token (25317, tài khoản 1197, kẹt từ 07/10): không có cách phân biệt chắc với lượt đang chạy thật.
- Chiến dịch engine mà dòng bị bên khác ghi lại sau lượt engine cuối, hoặc còn data "đang chạy".

Cả hai hiện ở nhóm (E) mới của câu dò `node scripts/engine-v2-stuck-accounts.cjs` (chỉ đọc), kèm chữ "ĐANG ĐÓNG cổng bảo trì" khi đúng là vậy.
Sau khi apply, nhóm "cần xem" của (E) phải luôn 0 quá vài phút.

## Kiểm

- `CHAT_REPO=… LC_ALL=C node scripts/engine-orphan-campaign-v761-smoke.cjs [--seed N]`: 12 nhóm, PostgreSQL 17. Trên thân đang chạy tái hiện đúng hai ca
  thật (kẹt mãi, cổng bảo trì đóng); trên V761 hết. 18 loại không được đụng (bộ cũ, tạm dừng, đã xoá, còn lease, làn riêng…). Chạy đồng thời: claim / tạm
  dừng / bộ cũ chen giữa lúc tìm và lúc khoá, 20 claim tranh với 2 job. 300 chiến dịch ngẫu nhiên: mọi kết quả khác giống hệt thân cũ.
  `V761_MUTANT=<tên>` bỏ một điều kiện: cả 8 bản hỏng đều bị bắt.
- Bộ kịch bản sự cố Zalo: `SCENARIO_ORPHAN_CAMPAIGN=1` (kèm `SCENARIO_ACCOUNT_HOLD=1 SCENARIO_PARALLEL_RUN=1 SCENARIO_ORPHAN_RUNS=1 SCENARIO_TARGET_CHECK=1
  SCENARIO_FACEBOOK_MIGRATIONS=1`), kịch bản mới S18. Facebook: `FB_SCENARIO_ORPHAN_CAMPAIGN=1` (kèm `FB_SCENARIO_ORPHAN_RUNS=1`).

- `CHAT_REPO=… LC_ALL=C node scripts/engine-orphan-campaign-v761-sim.cjs [--seed N] [--seeds K] [--steps 400] [--accounts 20] [--old]`: trigger đổi trạng
  thái thật của `auto_campaigns` (đọc production 12/12) và giả lập dài bằng hàm engine thật: engine và bộ cũ xen kẽ, làn riêng, mất mạng, máy cũ quay
  lại, mở lại app, mất câu trả lời, nghỉ dài, khách tạm dừng / chạy tiếp / xoá, job mỗi phút. Không trả nhầm chiến dịch đang có người giữ, không gửi
  trùng, hết chuyện thì không kẹt và chạy nốt được hết data. `--old` (thân cũ) kẹt 4–8 chiến dịch mỗi hạt.

## Ảnh hưởng khác (rà 12/12)

- Trigger của `auto_campaigns`: chuyển "đang chạy" → "chờ xử lý" không bị trigger nào chặn, kể cả khi nhân viên đã hết quyền ứng dụng. Mốc tạm dừng / hoàn
  thành, lịch, ghi chú, nguồn Nhóm data không đổi. Yêu cầu "đang dừng" của quyền ứng dụng đang chờ chiến dịch kẹt thì nay hoàn tất được.
- Thông báo cho khách: cài mặc định chỉ báo "hoàn thành" / "tạm dừng" nên khách không nhận gì thêm; production có 0 người chọn báo "chờ xử lý".
- Sự kiện `note` không gắn lượt: bộ kiểm lỗi chỉ đọc loại `interrupted`; job dọn 30 ngày xoá được cả dòng không gắn lượt.
- Dữ liệu thật 10:04 VN 12/12: 561 chiến dịch đang chạy, 508 của engine đều còn lease (16 cái im lặng quá 10 phút) nên không cái nào bị đụng; 52 của bộ
  cũ có token nên bị bỏ qua; còn 25317. Apply lúc đó thì không chiến dịch nào đổi trạng thái.
- Bộ cũ: mọi app từ 9.1.0 (bản cũ hơn không vào được DB từ V435) và App Server nhận chiến dịch qua `aka_agent_claim_campaign_runtime_v2`, luôn ghi token.

## Theo dõi

`cron.job_run_details` của job 113 (lần dài nhất phải dưới vài giây), sự kiện `orphan_campaign`, nhóm (E) của câu dò. Gỡ: file gỡ ở đầu tài liệu (làm
PostgREST nạp lại schema nên chạy ngoài giờ làm việc).

```sql
select created_at, campaign_id, data from public.auto_engine_target_events
 where kind = 'note' and data->>'via' = 'orphan_campaign' order by id desc limit 50;
```
