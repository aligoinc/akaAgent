# V736: đăng nhóm bị Facebook từ chối vì giới hạn tần suất (FB02): data và nhóm chia sẻ kèm về hàng đợi

**Tình trạng:** đã apply akachat 11:10:02 VN 08/12/2026 theo yêu cầu ("Mở PR và apply"; sổ `20261208041002`, md5 sổ = file `2a202937…`, không apply lại; dòng chính sách 596; [biên nhận](../migrations/snapshots/engine-facebook-v736/apply-receipt.json)). PR [#953](https://github.com/aligoinc/akaAgent/pull/953) vào `dev_3`, chưa merge.

Câu 42392 của hộp thư lỗi (UNK01 ở bước `share_post` của đăng nhóm: "Không xác nhận được bài đã đăng vào nhóm chia sẻ kèm"). Anh chốt 08/12/2026 qua hộp chọn: "Cả hai về hàng đợi, điều kiện chặt".

## Lỗi

Đăng nhóm kèm nhóm chia sẻ: app chọn sẵn tối đa 3 nhóm trong hộp "Tạo bài viết" (chip "+ N nhóm") rồi bấm Đăng một lần. Khi Facebook ghi chữ đỏ "giới hạn tần suất bạn đăng bài" (FB02), block 2871 (`[engine] fb_verify_group_post_form_closed`) ném lỗi. Bộ lập lịch Desktop coi dòng "lỗi" sau dấu gửi là "không rõ đã gửi", nên:

- data chính đóng (không đăng lại), chiến dịch tạm dừng;
- mỗi nhóm chia sẻ kèm đóng UNK01 "Không xác nhận được bài đã đăng vào nhóm chia sẻ kèm" và **tính một lượt đăng nhóm**, dù bài chưa lên.

Bằng chứng bài chưa lên: ảnh + DOM yêu cầu 44 / 45 (27/11) và 90 (08/12, lượt 2895909 có 3 nhóm chia sẻ): hộp "Tạo bài viết" còn mở, nội dung còn trong ô soạn, nút Đăng không có `aria-disabled`, không có vòng quay "Đang đăng", chữ đỏ nằm ngay dưới nút Đăng trong hộp; trang nhóm phía sau không có bài của tài khoản.

Số đo (chỉ đọc, 08/12): 7 ngày 53 lượt nhóm chia sẻ UNK01 ở 4 tổ chức, bài chính FB02 44 lượt / 20 lần đăng (còn lại 9 lượt bài chính FB30, không đổi). FB02 là chữ đỏ duy nhất trong hộp Tạo bài viết mà nhóm chia sẻ bị đóng + tính lượt (FB48 / FB49 / FB50 / FB54 trả `ok:false`, nhóm chia sẻ về hàng đợi). FB02 là Facebook hạn chế theo tài khoản, không phải nhóm từ chối: các nhóm đó đăng lại được khi tài khoản hết bị hạn chế (bài chính 7/9 lần, nhóm chia sẻ 15/15 lần, trung vị ~29–34 giờ sau).

Bộ cũ (tài khoản "chạy ngẫu nhiên", block 2624) đã cho nhóm chia sẻ về hàng đợi (`requeueRemainingOnSettle`), không đổi.

## Sửa

`migrations/migration_v736_engine_facebook_group_post_frequency_requeue.sql`, sinh bằng `node scripts/build-v736-sql.cjs` (nguồn kiểm `scripts/fixtures/engine-v2-facebook/v736-live-20261208.json`, đọc bằng `scripts/engine-v2-facebook/v736-read-live.sql`). Chỉ dữ liệu, không DDL, không nạp lại schema PostgREST.

- Block 2871 (bản "[engine]"; bộ cũ 2624 không đổi), nhánh dò sớm của V673 (thấy chữ đỏ 2 vòng liền): nếu nút Đăng còn bấm được (`(GroupPostSubmitButtonAfterClick)[not(@aria-disabled='true')]`) và không thấy `GroupPostPostingNotice` thì trả kết quả rõ ràng `actionResult` FB02, `statusCode: campaign_detail_error`, `operationState: not_committed` thay vì ném lỗi. Không thỏa điều kiện thì ném lỗi như cũ. Nhánh hết giờ (element 1710) giữ nguyên. md5 `9345a22b…` → `26463824…`; dòng danh mục bước 4 ghi md5 mới.
- Một dòng `auto_outcome_policies` FB02 × `fb_post_group` (nguồn `v736`): `target_effect = requeue`. Mọi trường khác lấy như hôm nay (dòng "lỗi", không tính lượt, tạm dừng chiến dịch, câu ghi chú "Facebook báo tài khoản đăng bài vào nhóm quá nhanh (FB02). Giảm số bài mỗi giờ hoặc tăng thời gian nghỉ, rồi bấm Tiếp tục chiến dịch.").

Kết quả ở bộ lập lịch Desktop (mọi bản chạy engine Facebook, từ 9.9.0: đường kết quả rõ ràng của bước xác nhận đăng nhóm và đường nhóm chia sẻ "chưa giao" đã có sẵn):

| | Hôm nay | Sau V736 |
|---|---|---|
| Data chính | đóng, dòng "lỗi" FB02 | về hàng đợi, dòng "lỗi" FB02 |
| Nhóm chia sẻ kèm | đóng UNK01, tính lượt, dòng "không rõ" | về hàng đợi (SYS01, không dòng lịch sử), trả lượt đã giữ chỗ |
| Chiến dịch | tạm dừng | tạm dừng (như cũ) |
| Lượt đăng nhóm | không tính bài chính, tính mỗi nhóm chia sẻ | không tính |
| Dòng tiến trình | `⚠️ Đăng bài "<nhóm>": … (FB02)` (không rõ), mỗi nhóm chia sẻ một dòng `⚠️ … (UNK01)` | `❌ Đăng bài "<nhóm>": … (FB02)` (chưa gửi, như FB50 / FB05); nhóm chia sẻ không in dòng |

Không đổi: FB02 khi nút Đăng có `aria-disabled` hoặc còn "Đang đăng" (không chắc bài chưa lên): ném lỗi như cũ, data đóng, nhóm chia sẻ UNK01. Dòng chính sách mới áp cho cả lượt này nhưng luật `no_requeue_after_delivery` của `aka_agent_engine_report_v1` giữ data đóng (dấu gửi "không rõ"). FB02 ở thao tác khác (kết bạn có dòng riêng 278, comment, đăng trang) không lấy dòng mới.

Gỡ: `migrations/rollback_v736_engine_facebook_group_post_frequency_requeue.sql` (chỉ chạy khi block đang đúng bản V736; tắt dòng chính sách, không xoá). Apply lại sau khi gỡ phải xoá dòng nguồn `v736` đã tắt.

## Khi nào có hiệu lực

Ngay khi apply với mọi máy chạy engine Facebook: Desktop đọc code block từ DB mỗi lượt, chính sách do DB tính lúc báo kết quả. Không đổi element, dấu hiệu, workflow.

## Kiểm

- `CHAT_REPO=<thư mục có node_modules/pg> CHROMIUM_PATH=<Chrome> LC_ALL=C node scripts/engine-v2-facebook/v736-smoke.cjs` (thêm `V736_DOMS=<thư mục DOM thật>`, không đưa DOM vào repo):
  - SQL (PostgreSQL 17, DB như production sau V735): DB thử ra đúng chính sách gộp đọc 08/12; apply chỉ đổi block 2871, bước 4, thêm một dòng chính sách; trên lưới mọi mã × 10 thao tác × trạng thái (không / 21 / 22) × 3 pha chỉ FB02 ở đăng nhóm đổi và chỉ `target_effect`; không apply lại được (sổ, block, chính sách gộp đã đổi, dòng nguồn v736 còn); bản gỡ trả mọi quyết định về như cũ. 7/7.
  - Chromium, chạy nguyên code block 2871 bản đang chạy và bản V736 trên trang nhóm giả dựng theo DOM thật: chữ đỏ tiếng Việt / tiếng Anh trong hộp, nút bấm được → bản mới báo chưa gửi sau 3,5 giây (bản cũ ném lỗi cùng lúc); nút `aria-disabled`, còn "Đang đăng", chữ chỉ ở ngoài hộp, hộp đóng → y như cũ. DOM thật yêu cầu 90: bản cũ ném lỗi, bản mới báo chưa gửi. 10/10.
- `CHAT_REPO=… FB_DESKTOP_ONLY=V736 LC_ALL=C node scripts/engine-v2-facebook/desktop-fb-smoke.cjs`: bộ lập lịch Desktop thật + PostgreSQL 17, đăng nhóm kèm 2 nhóm chia sẻ, code block 2871 thật. Bản đang chạy tái hiện lỗi (data chính + 2 nhóm chia sẻ đóng "không rõ"); bản V736: cả 3 về hàng đợi, nhóm chia sẻ SYS01 không dòng lịch sử, lượt đăng nhóm 0, chiến dịch tạm dừng với câu FB02; nút `aria-disabled` / "Đang đăng" / nhánh hết giờ như cũ; FB49 và hộp đóng không đổi. 4/4.

- Cùng 4 ca Desktop chạy trên cây mã của bản đã phát hành (08/12; 24 giờ qua 164 nhân viên dùng 11.3, 88 dùng 11.4): 11.3.0 (`81f6a203`) 4/4, 11.4.0 (`456206b9`) 4/4. Cách dựng: `git archive <commit> src packages package.json tsconfig*.json` vào một thư mục, chép `scripts/` và `migrations/` của nhánh này vào, nối `node_modules`, rồi chạy bộ kiểm trong thư mục đó (bộ kiểm dựng bộ lập lịch từ `src/` cạnh nó).
- Chạy thử trên production trong một giao dịch rồi huỷ (08/12 11:02 VN): chốt chặn trước / sau đều qua, block ra md5 `26463824…`, dòng chính sách mới là dòng duy nhất nguồn `v736`, chính sách gộp FB02 ở đăng nhóm mọi pha chỉ đổi `target_effect` sang `requeue` (không tính lượt, tạm dừng chiến dịch giữ nguyên), FB02 ở kết bạn không lấy dòng mới. Đọc lại sau đó: block vẫn `9345a22b…`, không dòng nguồn `v736`, sổ chưa có V736.

## Theo dõi sau apply

```sql
-- FB02 đăng nhóm theo pha: before_send = Facebook từ chối cả lần đăng (về hàng đợi); in_flight = vẫn "không rõ" như cũ.
select o.phase, o.delivery_state, count(*) from public.auto_engine_outcomes o
 where o.created_at > now() - interval '24 hours' and o.action_code = 'fb_post_group' and o.error_code = 'err_group_post_frequency_limit'
 group by 1, 2;
-- Nhóm chia sẻ kèm đóng "không rõ" (phải giảm hẳn; còn lại là bài chính FB30 hoặc FB02 không chắc).
select count(*) from public.auto_engine_outcomes o
 where o.created_at > now() - interval '24 hours' and o.action_code = 'fb_post_group' and o.error_code = 'err_engine_unknown_delivery'
   and o.signal->>'message' = 'Không xác nhận được bài đã đăng vào nhóm chia sẻ kèm';
```
